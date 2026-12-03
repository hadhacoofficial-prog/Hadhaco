import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const upload = vi.fn();

vi.mock("@hadha/shared-api", () => ({
  api: { upload: (...args: unknown[]) => upload(...args) },
  isApiError: (e: unknown) =>
    typeof e === "object" && e !== null && "kind" in e,
}));

import { uploadImage } from "./mediaApi";

const params = {
  presetId: "product",
  file: new File(["x"], "a.jpg", { type: "image/jpeg" }),
  ownerType: "product",
  ownerId: "p1",
};
const networkError = { kind: "network" };

describe("uploadImage", () => {
  beforeEach(() => {
    upload.mockReset();
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it("uses a 120s timeout per attempt", async () => {
    upload.mockResolvedValue({ id: "i1" });
    await uploadImage(params);
    expect(upload).toHaveBeenCalledWith(
      expect.stringMatching(
        /^\/admin\/media\/product\/upload\?owner_type=product&client_upload_id=[0-9a-f-]{36}&owner_id=p1$/,
      ),
      expect.any(FormData),
      { timeoutMs: 120_000 },
    );
  });

  it("retries a dropped connection and returns the later success", async () => {
    upload
      .mockRejectedValueOnce(networkError)
      .mockResolvedValueOnce({ id: "i1" });
    const promise = uploadImage(params);
    await vi.runAllTimersAsync();
    await expect(promise).resolves.toEqual({ id: "i1" });
    expect(upload).toHaveBeenCalledTimes(2);
    // Same idempotency id on the retry, so the server can dedupe.
    expect(upload.mock.calls[1][0]).toBe(upload.mock.calls[0][0]);
  });

  it("gives up after 3 attempts on repeated network failure", async () => {
    upload.mockRejectedValue(networkError);
    const promise = uploadImage(params);
    const assertion = expect(promise).rejects.toBe(networkError);
    await vi.runAllTimersAsync();
    await assertion;
    expect(upload).toHaveBeenCalledTimes(3);
  });

  it("does not retry an HTTP error such as a validation 422", async () => {
    const httpError = { kind: "http", status: 422 };
    upload.mockRejectedValue(httpError);
    await expect(uploadImage(params)).rejects.toBe(httpError);
    expect(upload).toHaveBeenCalledTimes(1);
  });
});
