import { describe, expect, it } from "vitest";
import { classifyFile, thumbnailSize } from "./prepare";

describe("préparation des radiographies", () => {
  it("réduit la miniature à 320 px sur le grand côté, sans agrandir", () => {
    expect(thumbnailSize(3000, 2000)).toEqual([320, 213]);
    expect(thumbnailSize(1000, 4000)).toEqual([80, 320]);
    expect(thumbnailSize(200, 100)).toEqual([200, 100]);
  });

  it("reconnaît le type par contenu, MIME ou extension", () => {
    const dicm = new Uint8Array(132);
    dicm.set([0x44, 0x49, 0x43, 0x4d], 128);
    const none = new Uint8Array(132);
    expect(classifyFile("sans-extension", "", new Uint8Array([...dicm, 0]))).toBe("dicom");
    expect(classifyFile("a.DCM", "", none)).toBe("dicom");
    expect(classifyFile("a.jpeg", "", none)).toBe("jpeg");
    expect(classifyFile("a", "image/png", none)).toBe("png");
    expect(classifyFile("a.gif", "image/gif", none)).toBeNull();
  });
});
