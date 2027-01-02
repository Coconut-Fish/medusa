import {
  extractDescriptionImageUrls,
  replaceDescriptionImages,
  sanitizeDescription,
} from "../html"

describe("sanitizeDescription", () => {
  it("strips script and iframe tags and inline handlers", () => {
    const sanitized = sanitizeDescription(
      '<p onclick="evil()">a</p><script>alert(1)</script><iframe src="x"></iframe><p>b</p>'
    )

    expect(sanitized).not.toContain("<script")
    expect(sanitized).not.toContain("alert(1)")
    expect(sanitized).not.toContain("<iframe")
    expect(sanitized).not.toContain("onclick")
    expect(sanitized).toContain("<p>a</p>")
    expect(sanitized).toContain("<p>b</p>")
  })
})

describe("extractDescriptionImageUrls", () => {
  it("extracts unique alicdn URLs in order", () => {
    const urls = extractDescriptionImageUrls(
      '<img src="https://cbu01.alicdn.com/img/a.jpg"><img src="https://cbu01.alicdn.com/img/b.jpg"><img src="https://cbu01.alicdn.com/img/a.jpg"><p>https://other.example.com/x.jpg</p>'
    )

    expect(urls).toEqual([
      "https://cbu01.alicdn.com/img/a.jpg",
      "https://cbu01.alicdn.com/img/b.jpg",
    ])
  })
})

describe("replaceDescriptionImages", () => {
  it("rewrites both plain and HTML-escaped URLs", () => {
    const urlMap = new Map([
      ["https://cbu01.alicdn.com/img/a.jpg", "https://files.test/uploads/a.jpg"],
    ])

    const rewritten = replaceDescriptionImages(
      '<img src="https://cbu01.alicdn.com/img/a.jpg"><a href="https://cbu01.alicdn.com/img/a.jpg?w=100&amp;h=100">x</a>',
      urlMap
    )

    expect(rewritten).toContain("https://files.test/uploads/a.jpg")
    expect(rewritten).not.toContain("cbu01.alicdn.com/img/a.jpg")
    expect(rewritten).toContain("?w=100&amp;h=100")
  })
})
