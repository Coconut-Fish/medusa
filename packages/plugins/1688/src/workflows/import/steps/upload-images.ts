import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import type { Logger } from "@medusajs/framework/types"
import type { Alibaba1688ProductInfo } from "../../../types/alibaba-1688/product"
import {
  extractDescriptionImageUrls,
  replaceDescriptionImages,
  sanitizeDescription,
} from "../../../lib/mappers/html"

export const upload1688ImagesStepId = "upload-1688-images"

export type Upload1688ImagesStepInput = {
  productInfo: Alibaba1688ProductInfo
  maxImages: number
  /**
   * The existing product, used to reuse already-uploaded images when the
   * 1688 gallery didn't change.
   */
  existingProduct: {
    metadata: Record<string, unknown> | null
    images: { url: string }[]
  } | null
}

export type Upload1688ImagesStepOutput = {
  galleryUrls: string[]
  description: string | null
  uploadedFileIds: string[]
  warnings: string[]
}

const IMAGE_CDN_HOST = "cbu01.alicdn.com"
const MAX_DESCRIPTION_IMAGES = 20
const MAX_FILE_SIZE = 10 * 1024 * 1024

const EXTENSION_MIME_TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  bmp: "image/bmp",
  webp: "image/webp",
}

/**
 * The absolute URL of a 1688 image path. The API returns paths relative to
 * the image CDN; absolute URLs are accepted only for the image CDN host
 * (`alicdn.com`, forced to https) — anything else is treated as a
 * CDN-relative path, so the server never fetches a foreign host.
 */
export function alibaba1688ImageUrl(path: string): string {
  const asCdnPath = (value: string) =>
    `https://${IMAGE_CDN_HOST}/${value.replace(/^\/+/, "")}`

  if (path.startsWith("http://") || path.startsWith("https://")) {
    try {
      const url = new URL(path)
      if (
        url.hostname === "alicdn.com" ||
        url.hostname.endsWith(".alicdn.com")
      ) {
        return `https://${url.host}${url.pathname}${url.search}`
      }
    } catch {
      // not a parseable URL: fall through to the CDN-relative treatment
    }
    return asCdnPath(path)
  }

  return asCdnPath(path)
}

/**
 * Downloads the offer's gallery and description images from the 1688 CDN,
 * uploads them to the Medusa file service and rewrites the description with
 * the uploaded URLs. Gallery images that are already uploaded (the 1688 image
 * paths stored on the previous import match) are reused instead of being
 * downloaded again. Downloads that fail degrade to the original CDN URL.
 */
export const upload1688ImagesStep = createStep(
  upload1688ImagesStepId,
  async (
    input: Upload1688ImagesStepInput,
    { container }
  ): Promise<StepResponse<Upload1688ImagesStepOutput, string[]>> => {
    const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
    const warnings: string[] = []
    const uploadedFileIds: string[] = []
    const galleryUrls: string[] = []

    const paths = (input.productInfo.image?.images ?? [])
      .map(String)
      .slice(0, input.maxImages)

    // Reuse the previous import's uploaded gallery when the paths match
    const existingPaths = readExistingImagePaths_(input.existingProduct)
    const existingUrls = (input.existingProduct?.images ?? []).map(
      (image) => image.url
    )
    const canReuse =
      input.existingProduct !== null &&
      paths.length > 0 &&
      existingPaths.length === paths.length &&
      existingPaths.every((path, index) => path === paths[index]) &&
      existingUrls.length >= paths.length

    if (canReuse) {
      galleryUrls.push(...existingUrls.slice(0, paths.length))
    }

    const description = input.productInfo.description
      ? sanitizeDescription(input.productInfo.description)
      : null
    const descriptionUrls = description
      ? extractDescriptionImageUrls(description).slice(0, MAX_DESCRIPTION_IMAGES)
      : []

    // Everything that still needs a download: gallery (when not reused) and
    // description images
    const galleryDownloads: string[] = canReuse
      ? []
      : paths.map((path) => alibaba1688ImageUrl(path))
    const downloads: { url: string; kind: "gallery" | "description" }[] = [
      ...galleryDownloads.map((url) => ({ url, kind: "gallery" as const })),
      ...descriptionUrls
        .filter((url) => !galleryDownloads.includes(url))
        .map((url) => ({ url, kind: "description" as const })),
    ]

    const urlMap = new Map<string, string>()

    if (downloads.length) {
      const files = await downloadImages_(downloads, logger, warnings)

      if (files.length) {
        const fileService = container.resolve(Modules.FILE)
        const uploaded = await fileService.createFiles(
          files.map((file) => ({
            filename: file.filename,
            mimeType: file.mimeType,
            content: file.content.toString("base64"),
            access: "public",
          }))
        )

        files.forEach((file, index) => {
          const uploadedFile = uploaded[index]
          if (!uploadedFile?.url) {
            return
          }
          uploadedFileIds.push(uploadedFile.id)
          urlMap.set(file.url, uploadedFile.url)
          if (file.kind === "gallery") {
            galleryUrls.push(uploadedFile.url)
          }
        })
      }
    }

    // Gallery slots whose download failed keep the CDN URL
    for (const url of galleryDownloads) {
      if (!urlMap.has(url)) {
        warnings.push(
          `Failed to download image ${url}; keeping the 1688 CDN URL`
        )
        galleryUrls.push(url)
      }
    }

    const rewrittenDescription = description
      ? replaceDescriptionImages(description, urlMap)
      : null

    return new StepResponse(
      {
        galleryUrls,
        description: rewrittenDescription,
        uploadedFileIds,
        warnings,
      },
      uploadedFileIds
    )
  },
  async (uploadedFileIds, { container }) => {
    if (!uploadedFileIds?.length) {
      return
    }

    const fileService = container.resolve(Modules.FILE)
    await fileService.deleteFiles(uploadedFileIds)
  }
)

function readExistingImagePaths_(
  existingProduct: Upload1688ImagesStepInput["existingProduct"]
): string[] {
  const metadata = existingProduct?.metadata?._1688 as
    | { imagePaths?: unknown }
    | undefined
  const paths = metadata?.imagePaths
  return Array.isArray(paths) ? paths.map(String) : []
}

type DownloadedFile = {
  url: string
  kind: "gallery" | "description"
  filename: string
  mimeType: string
  content: Buffer
}

async function downloadImages_(
  downloads: { url: string; kind: "gallery" | "description" }[],
  logger: Logger,
  warnings: string[]
): Promise<DownloadedFile[]> {
  const files = await Promise.all(
    downloads.map(async ({ url, kind }): Promise<DownloadedFile | null> => {
      try {
        const response = await fetch(url, {
          // a validated alicdn URL must not be able to bounce somewhere else
          redirect: "manual",
          signal: AbortSignal.timeout(20_000),
        })
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`)
        }

        const contentType = response.headers.get("content-type") ?? ""
        const buffer = await readCappedBody_(response, MAX_FILE_SIZE)

        const filename = decodeURIComponent(
          new URL(url).pathname.split("/").pop() ?? "image"
        )
        const mimeType =
          contentType.split(";")[0] ||
          EXTENSION_MIME_TYPES[
            filename.split(".").pop()?.toLowerCase() ?? ""
          ] ||
          ""

        if (!mimeType.startsWith("image/")) {
          throw new Error(
            `not an image (${contentType || "no content type"})`
          )
        }

        return { url, kind, filename, mimeType, content: buffer }
      } catch (error) {
        const message =
          error instanceof Error ? error.message : String(error)
        logger.warn?.(`1688 import: failed to download ${url}: ${message}`)
        warnings.push(`Failed to download image ${url}: ${message}`)
        return null
      }
    })
  )

  return files.filter((file): file is DownloadedFile => file !== null)
}

/**
 * Reads the response body with a hard byte cap, cancelling the download as
 * soon as the cap is exceeded instead of buffering the whole body first.
 */
async function readCappedBody_(
  response: Response,
  maxBytes: number
): Promise<Buffer> {
  const reader = response.body?.getReader()
  if (!reader) {
    return Buffer.alloc(0)
  }

  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) {
      break
    }
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel()
      throw new Error(`image larger than ${maxBytes} bytes`)
    }
    chunks.push(value)
  }

  return Buffer.concat(chunks)
}
