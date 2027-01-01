import { alibaba1688ImageUrl } from "../upload-images"

describe("alibaba1688ImageUrl", () => {
  it("joins relative paths onto the image CDN", () => {
    expect(alibaba1688ImageUrl("img/extra/foo.jpg")).toBe(
      "https://cbu01.alicdn.com/img/extra/foo.jpg"
    )
    expect(alibaba1688ImageUrl("/img/extra/foo.jpg")).toBe(
      "https://cbu01.alicdn.com/img/extra/foo.jpg"
    )
  })

  it("accepts absolute alicdn URLs, forced to https", () => {
    expect(alibaba1688ImageUrl("http://cbu01.alicdn.com/img/a.jpg")).toBe(
      "https://cbu01.alicdn.com/img/a.jpg"
    )
    expect(alibaba1688ImageUrl("https://img.alicdn.com/img/b.png")).toBe(
      "https://img.alicdn.com/img/b.png"
    )
    expect(alibaba1688ImageUrl("https://cbu01.alicdn.com/img/a.jpg?x=1")).toBe(
      "https://cbu01.alicdn.com/img/a.jpg?x=1"
    )
  })

  it("treats foreign hosts as CDN-relative paths", () => {
    expect(
      alibaba1688ImageUrl("http://169.254.169.254/latest/meta-data")
    ).toBe(
      "https://cbu01.alicdn.com/http://169.254.169.254/latest/meta-data"
    )
    expect(alibaba1688ImageUrl("https://evil.com/img/a.jpg")).toBe(
      "https://cbu01.alicdn.com/https://evil.com/img/a.jpg"
    )
    expect(alibaba1688ImageUrl("https://alicdn.com.evil.com/img/a.jpg")).toBe(
      "https://cbu01.alicdn.com/https://alicdn.com.evil.com/img/a.jpg"
    )
  })
})
