import { newSpecPage, SpecPage } from "@stencil/core/testing";
import { Histogram, VviinnPriceRange } from "./vviinn-range-filter";
import { Interval } from "../../interfaces";

const histogram = (start: number, end: number): Histogram => [
  {
    label: `${start}-${end}`,
    active: true,
    value: { interval: { start, end }, frequency: 5 },
  },
];

const COMMIT_DELAY_MS = 500;

type Slider = "fromSlider" | "toSlider";

const setup = async (showIntervalInputs = false) => {
  const page = await newSpecPage({
    components: [VviinnPriceRange],
    html: `<vviinn-range-filter></vviinn-range-filter>`,
  });
  const handler = jest.fn();
  const root = page.root as HTMLVviinnRangeFilterElement;
  root.intervalChangeHandler = handler;
  root.histogram = histogram(0, 1000);
  root.showIntervalInputs = showIntervalInputs;
  await page.waitForChanges();
  return { page, root, handler };
};

const slider = (page: SpecPage, id: Slider) =>
  page.root.shadowRoot.querySelector(`#${id}`) as HTMLInputElement;

const moveTo = (page: SpecPage, id: Slider, value: number) => {
  const input = slider(page, id);
  input.value = String(value);
  input.dispatchEvent(new Event("input"));
  input.dispatchEvent(new Event("change"));
};

const keyboardSteps = async (
  page: SpecPage,
  id: Slider,
  values: number[],
  stepMs = 33,
) => {
  for (const value of values) {
    moveTo(page, id, value);
    await page.waitForChanges();
    jest.advanceTimersByTime(stepMs);
  }
};

const drag = async (page: SpecPage, id: Slider, value: number) => {
  slider(page, id).dispatchEvent(new Event("pointerdown"));
  moveTo(page, id, value);
  await page.waitForChanges();
};

const sentIntervals = (handler: jest.Mock): Interval[] =>
  handler.mock.calls.map(([{ interval }]) => interval);

const labels = (page: SpecPage) =>
  Array.from(page.root.shadowRoot.querySelectorAll(".label")).map((label) =>
    label.textContent.replace(/\D/g, ""),
  );

describe("vviinn-range-filter keyboard commit", () => {
  beforeEach(() =>
    jest.useFakeTimers({
      doNotFake: [
        "nextTick",
        "setImmediate",
        "queueMicrotask",
        "requestAnimationFrame",
      ],
    }),
  );
  afterEach(() => jest.useRealTimers());

  it("sends one interval after the last of many keyboard steps", async () => {
    const { page, handler } = await setup();

    await keyboardSteps(page, "fromSlider", [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(handler).not.toHaveBeenCalled();

    jest.advanceTimersByTime(COMMIT_DELAY_MS);
    expect(sentIntervals(handler)).toEqual([{ start: 10, end: 1000 }]);
  });

  it("shows every keyboard step at once", async () => {
    const { page } = await setup();

    await keyboardSteps(page, "fromSlider", [1, 2, 3]);
    expect(labels(page)[0]).toBe("3");

    await keyboardSteps(page, "toSlider", [999]);
    expect(labels(page)[1]).toBe("999");
  });

  it("treats key presses closer than the delay as one adjustment", async () => {
    const { page, handler } = await setup();

    await keyboardSteps(page, "fromSlider", [1, 2, 3], COMMIT_DELAY_MS - 100);
    jest.advanceTimersByTime(COMMIT_DELAY_MS);

    expect(sentIntervals(handler)).toEqual([{ start: 3, end: 1000 }]);
  });

  it("sends once per adjustment when pauses exceed the delay", async () => {
    const { page, handler } = await setup();

    await keyboardSteps(page, "fromSlider", [1, 2], COMMIT_DELAY_MS + 100);

    expect(sentIntervals(handler)).toEqual([
      { start: 1, end: 1000 },
      { start: 2, end: 1000 },
    ]);
  });

  it("sends a pointer drag at once on release", async () => {
    const { page, handler } = await setup();

    await drag(page, "toSlider", 500);

    expect(sentIntervals(handler)).toEqual([{ start: 0, end: 500 }]);
  });

  it("folds pending keyboard steps into a drag that follows them", async () => {
    const { page, handler } = await setup();

    await keyboardSteps(page, "fromSlider", [1, 2]);
    await drag(page, "toSlider", 500);
    jest.advanceTimersByTime(COMMIT_DELAY_MS);

    expect(sentIntervals(handler)).toEqual([{ start: 2, end: 500 }]);
  });

  it("delays a keyboard step that follows a drag", async () => {
    const { page, handler } = await setup();

    await drag(page, "toSlider", 500);
    await keyboardSteps(page, "toSlider", [499]);
    expect(handler).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(COMMIT_DELAY_MS);
    expect(sentIntervals(handler)).toEqual([
      { start: 0, end: 500 },
      { start: 0, end: 499 },
    ]);
  });

  it("delays a keyboard step after a tap that did not move the slider", async () => {
    const { page, handler } = await setup();

    slider(page, "fromSlider").dispatchEvent(new Event("pointerdown"));
    slider(page, "fromSlider").dispatchEvent(new KeyboardEvent("keydown"));
    await keyboardSteps(page, "fromSlider", [1]);
    expect(handler).not.toHaveBeenCalled();

    jest.advanceTimersByTime(COMMIT_DELAY_MS);
    expect(sentIntervals(handler)).toEqual([{ start: 1, end: 1000 }]);
  });

  it("sends pending keyboard steps when the slider loses focus", async () => {
    const { page, handler } = await setup();

    await keyboardSteps(page, "fromSlider", [1, 2]);
    slider(page, "fromSlider").dispatchEvent(new Event("blur"));
    expect(sentIntervals(handler)).toEqual([{ start: 2, end: 1000 }]);

    jest.advanceTimersByTime(COMMIT_DELAY_MS);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("does not send on blur without pending steps", async () => {
    const { page, handler } = await setup();

    slider(page, "fromSlider").dispatchEvent(new Event("blur"));
    jest.advanceTimersByTime(COMMIT_DELAY_MS);

    expect(handler).not.toHaveBeenCalled();
  });

  it("folds pending keyboard steps into a typed value", async () => {
    const { page, handler } = await setup(true);

    await keyboardSteps(page, "fromSlider", [1, 2]);
    const toInput = page.root.shadowRoot.querySelector(
      'input[part="histogram-to-input"]',
    ) as HTMLInputElement;
    toInput.value = "700";
    toInput.dispatchEvent(new Event("blur"));
    jest.advanceTimersByTime(COMMIT_DELAY_MS);

    expect(sentIntervals(handler)).toEqual([{ start: 2, end: 700 }]);
  });

  it("drops pending keyboard steps when the selected interval is replaced", async () => {
    const { page, root, handler } = await setup();

    await keyboardSteps(page, "fromSlider", [1, 2]);
    root.selectedInterval = { start: 100, end: 900 };
    await page.waitForChanges();
    jest.advanceTimersByTime(COMMIT_DELAY_MS);

    expect(handler).not.toHaveBeenCalled();
    expect(labels(page)).toEqual(["100", "900"]);
  });

  it("keeps pending keyboard steps when an equal selected interval arrives", async () => {
    const { page, root, handler } = await setup();
    root.selectedInterval = { start: 100, end: 900 };
    await page.waitForChanges();

    await keyboardSteps(page, "fromSlider", [101, 102]);
    root.selectedInterval = { start: 100, end: 900 };
    await page.waitForChanges();
    jest.advanceTimersByTime(COMMIT_DELAY_MS);

    expect(sentIntervals(handler)).toEqual([{ start: 102, end: 900 }]);
  });

  it("keeps pending keyboard steps when a search answer replaces the histogram", async () => {
    const { page, root, handler } = await setup();

    await keyboardSteps(page, "fromSlider", [1, 2]);
    root.histogram = histogram(0, 2000);
    await page.waitForChanges();
    expect(labels(page)).toEqual(["2", "1000"]);

    jest.advanceTimersByTime(COMMIT_DELAY_MS);
    expect(sentIntervals(handler)).toEqual([{ start: 2, end: 1000 }]);
  });

  it("fits pending keyboard steps into the bounds of a new histogram", async () => {
    const { page, root, handler } = await setup();

    await keyboardSteps(page, "fromSlider", [20, 21]);
    root.histogram = histogram(10, 500);
    await page.waitForChanges();
    jest.advanceTimersByTime(COMMIT_DELAY_MS);

    expect(sentIntervals(handler)).toEqual([{ start: 21, end: 500 }]);
  });

  it("follows the selected interval when a new histogram arrives with nothing pending", async () => {
    const { page, root } = await setup();
    root.selectedInterval = { start: 100, end: 900 };
    await page.waitForChanges();

    await drag(page, "fromSlider", 300);
    root.histogram = histogram(0, 2000);
    await page.waitForChanges();

    expect(labels(page)).toEqual(["100", "900"]);
  });

  it("sends nothing when keyboard steps return to the applied interval", async () => {
    const { page, root, handler } = await setup();
    root.selectedInterval = { start: 100, end: 900 };
    await page.waitForChanges();

    await keyboardSteps(page, "fromSlider", [101, 100]);
    jest.advanceTimersByTime(COMMIT_DELAY_MS);

    expect(handler).not.toHaveBeenCalled();
    expect(labels(page)).toEqual(["100", "900"]);
  });

  it("sends nothing when keyboard steps return to the full range with no interval applied", async () => {
    const { page, handler } = await setup();

    await keyboardSteps(page, "fromSlider", [1, 0]);
    slider(page, "fromSlider").dispatchEvent(new Event("blur"));
    jest.advanceTimersByTime(COMMIT_DELAY_MS);

    expect(handler).not.toHaveBeenCalled();
  });

  it("sends pending keyboard steps on Escape, before the filter closes", async () => {
    const { page, handler } = await setup();

    await keyboardSteps(page, "fromSlider", [1, 2]);
    slider(page, "fromSlider").dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape" }),
    );

    expect(sentIntervals(handler)).toEqual([{ start: 2, end: 1000 }]);
  });

  it("keeps a step taken after a send when the sent interval comes back", async () => {
    const { page, root, handler } = await setup();

    await keyboardSteps(page, "fromSlider", [1]);
    jest.advanceTimersByTime(COMMIT_DELAY_MS);
    await keyboardSteps(page, "fromSlider", [2]);
    root.selectedInterval = { start: 1, end: 1000 };
    await page.waitForChanges();
    expect(labels(page)[0]).toBe("2");

    jest.advanceTimersByTime(COMMIT_DELAY_MS);
    expect(sentIntervals(handler)).toEqual([
      { start: 1, end: 1000 },
      { start: 2, end: 1000 },
    ]);
  });

  it("drops pending keyboard steps when removed from the page", async () => {
    const { page, root, handler } = await setup();

    await keyboardSteps(page, "fromSlider", [1, 2]);
    root.remove();
    jest.advanceTimersByTime(COMMIT_DELAY_MS);

    expect(handler).not.toHaveBeenCalled();
  });
});
