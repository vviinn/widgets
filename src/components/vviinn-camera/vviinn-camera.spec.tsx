import { newSpecPage } from "@stencil/core/testing";
import { VviinnExampleImage as VviinnCamera } from "./vviinn-camera";
import type { SearchStoreName } from "../../store/search.store";

it.each<[SearchStoreName, boolean]>([
  ["widget", true],
  ["components", false],
])(
  "tells the results of the %s store that a photo search starts",
  async (storeName, isTriggeredByVpsWidget) => {
    const page = await newSpecPage({
      components: [VviinnCamera],
      html: `<vviinn-camera store-name="${storeName}"></vviinn-camera>`,
    });
    const started = jest.fn();
    page.doc.addEventListener(
      "vviinnImageUploadStarted",
      (event: CustomEvent) => started(event.detail),
    );
    const camera = page.rootInstance as unknown as {
      srcObject: MediaStream;
      selectImage: () => Promise<void>;
    };
    // The photo itself needs a real camera, so only the start of the search is checked
    camera.srcObject = { getVideoTracks: () => [] } as unknown as MediaStream;

    await camera.selectImage().catch(() => {});

    expect(started).toHaveBeenCalledWith(
      expect.objectContaining({ isTriggeredByVpsWidget }),
    );
  },
);
