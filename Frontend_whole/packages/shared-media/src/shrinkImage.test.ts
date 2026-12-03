import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SHRINK_MAX_EDGE, shrinkImageForUpload } from "./shrinkImage";

const drawn: {
  width: number;
  height: number;
  type?: string;
  quality?: number;
}[] = [];
const close = vi.fn();
let encodedSize = 10;

class FakeOffscreenCanvas {
  constructor(
    public width: number,
    public height: number,
  ) {}
  getContext() {
    return { drawImage: vi.fn() };
  }
  async convertToBlob(opts: { type: string; quality: number }) {
    drawn.push({ width: this.width, height: this.height, ...opts });
    return new Blob(["x".repeat(encodedSize)], { type: opts.type });
  }
}

function bitmapOf(width: number, height: number) {
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(async () => ({ width, height, close })),
  );
}

const jpeg = (size = 1000, type = "image/jpeg") =>
  new File(["x".repeat(size)], "IMG_1.jpg", { type, lastModified: 7 });

describe("shrinkImageForUpload", () => {
  beforeEach(() => {
    drawn.length = 0;
    encodedSize = 10;
    close.mockClear();
    vi.stubGlobal("OffscreenCanvas", FakeOffscreenCanvas);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("scales a large JPEG down to the cap keeping its aspect", async () => {
    bitmapOf(4800, 3600);
    const out = await shrinkImageForUpload(jpeg());

    expect(drawn).toEqual([
      {
        width: SHRINK_MAX_EDGE,
        height: 1800,
        type: "image/jpeg",
        quality: 0.9,
      },
    ]);
    expect(out.name).toBe("IMG_1.jpg");
    expect(out.type).toBe("image/jpeg");
    expect(out.lastModified).toBe(7);
    expect(out.size).toBe(10);
    expect(close).toHaveBeenCalledOnce();
  });

  it("returns the original when already within the cap", async () => {
    bitmapOf(SHRINK_MAX_EDGE, 1000);
    const file = jpeg();
    expect(await shrinkImageForUpload(file)).toBe(file);
    expect(drawn).toEqual([]);
  });

  it("leaves non-JPEG files untouched (PNG/WebP may be transparent)", async () => {
    bitmapOf(5000, 5000);
    const png = jpeg(1000, "image/png");
    expect(await shrinkImageForUpload(png)).toBe(png);
    expect(drawn).toEqual([]);
  });

  it("keeps the original when the re-encode is not smaller", async () => {
    bitmapOf(5000, 4000);
    encodedSize = 5000;
    const file = jpeg(1000);
    expect(await shrinkImageForUpload(file)).toBe(file);
  });

  it("keeps the original when the image cannot be decoded", async () => {
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(async () => {
        throw new Error("bad");
      }),
    );
    const file = jpeg();
    expect(await shrinkImageForUpload(file)).toBe(file);
  });
});
