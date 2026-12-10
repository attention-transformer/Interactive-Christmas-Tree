"""Exercise the local page without opening a camera or contacting the Internet."""
import argparse
from contextlib import contextmanager
from pathlib import Path
import subprocess
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright


FAKE_STREAM = """
window.cameraCalls = 0;
navigator.mediaDevices.getUserMedia = async () => {
  window.cameraCalls++;
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 240;
  const ctx = canvas.getContext('2d');
  let frame = 0;
  const paint = () => {
    ctx.fillStyle = frame++ % 2 ? '#28304d' : '#27314e';
    ctx.fillRect(0, 0, 320, 240);
  };
  paint();
  const stream = canvas.captureStream(24);
  const track = stream.getVideoTracks()[0];
  const timer = setInterval(paint, 36);
  const stop = track.stop.bind(track);
  track.stop = () => { clearInterval(timer); stop(); };
  window.syntheticTrack = track;
  return stream;
};
"""
DENIED_CAMERA = """
window.cameraCalls = 0;
navigator.mediaDevices.getUserMedia = async () => {
  window.cameraCalls++;
  throw new DOMException('Denied by test', 'NotAllowedError');
};
"""
READABLE_WEBGL = """
const getContext = HTMLCanvasElement.prototype.getContext;
HTMLCanvasElement.prototype.getContext = function (kind, options) {
  if (kind === 'webgl2') options = { ...options, preserveDrawingBuffer: true };
  return getContext.call(this, kind, options);
};
"""
SIMULATED_MODEL = """
export const FilesetResolver = { forVisionTasks: async () => ({}) };
export const GestureRecognizer = {
  async createFromOptions() {
    return {
      recognizeForVideo() {
        const gesture = window.simulatedGesture;
        return { gestures: gesture ? [[{categoryName: gesture, score: .96}]] : [] };
      },
      close() {},
    };
  }
};
"""


def run(browser, url, previews, expected_renderer):
    unexpected_network = []
    js_errors = []

    def make_page(**options):
        context = browser.new_context(service_workers="block", **options)

        def block_external(route):
            if urlparse(route.request.url).hostname in ("localhost", "127.0.0.1"):
                route.continue_()
            else:
                unexpected_network.append(route.request.url)
                route.abort()

        context.route("**/*", block_external)
        page = context.new_page()
        page.on("pageerror", lambda error: js_errors.append(str(error)))
        return page

    def open_scene(page, renderer=None):
        response = page.goto(url, wait_until="networkidle")
        assert response.ok
        expect(page.locator("#scene canvas")).to_be_visible()
        if renderer:
            expect(page.locator(".stage")).to_have_attribute("data-renderer", renderer)
        expect(page.locator(".stage")).to_have_attribute("data-mode", "tree")

    page = make_page(viewport={"width": 1440, "height": 900})
    page.add_init_script(DENIED_CAMERA)
    shader_errors = []
    page.on("console", lambda message: shader_errors.append(message.text)
            if "Shader Error" in message.text else None)
    open_scene(page, expected_renderer)
    assert page.evaluate("window.cameraCalls") == 0
    canvas = page.locator("#scene canvas")
    tree = canvas.screenshot()
    if previews:
        page.screenshot(path=str(previews / "圣诞树.png"), full_page=True)
    page.locator("#scatter").click()
    expect(page.locator(".stage")).to_have_attribute("data-mode", "nebula")
    expect(page.locator("#scatter")).to_have_attribute("aria-pressed", "true")
    page.wait_for_timeout(1800)
    assert canvas.screenshot() != tree
    if previews:
        page.screenshot(path=str(previews / "星云.png"), full_page=True)
    page.locator("#gather").click()
    expect(page.locator(".stage")).to_have_attribute("data-mode", "tree")
    page.keyboard.press("ArrowRight")
    expect(page.locator(".stage")).to_have_attribute("data-mode", "nebula")
    page.keyboard.press("ArrowLeft")
    expect(page.locator(".stage")).to_have_attribute("data-mode", "tree")
    page.locator("#gather").evaluate("(button) => button.blur()")
    page.keyboard.press("Space")
    expect(page.locator(".stage")).to_have_attribute("data-mode", "nebula")
    page.locator("#camera-button").click()
    expect(page.locator("#camera-status")).to_have_text("相机权限被拒绝")
    expect(page.locator("#camera-feedback")).to_be_visible()
    assert page.evaluate("window.cameraCalls") == 1
    page.locator("#gather").click()
    expect(page.locator(".stage")).to_have_attribute("data-mode", "tree")
    assert not shader_errors, shader_errors
    print("PASS desktop WebGL/canvas, mouse, arrow keys, space, denied camera, startup privacy")
    page.context.close()

    page = make_page(viewport={"width": 390, "height": 844}, is_mobile=True,
                     has_touch=True, device_scale_factor=2, reduced_motion="reduce")
    page.add_init_script(DENIED_CAMERA)
    page.add_init_script(READABLE_WEBGL)
    open_scene(page, expected_renderer)
    stage = page.locator(".stage")
    expect(stage).to_have_attribute("data-motion", "reduced")
    expect(page.locator("#motion-note")).to_be_visible()
    assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
    assert page.locator(".intro").bounding_box()["y"] < stage.bounding_box()["y"]
    canvas = page.locator("#scene canvas")
    def frame():
        return canvas.evaluate("""async (canvas) => {
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          return canvas.toDataURL();
        }""")

    still = frame()
    if previews:
        page.screenshot(path=str(previews / "手机布局.png"), full_page=True)
    page.wait_for_timeout(380)
    assert frame() == still, "Reduced-motion frame is moving"
    page.locator("#scatter").tap()
    expect(stage).to_have_attribute("data-mode", "nebula")
    scattered = frame()
    assert scattered != still
    page.wait_for_timeout(380)
    assert frame() == scattered
    page.locator("#gather").tap()
    expect(stage).to_have_attribute("data-mode", "tree")
    assert frame() == still
    print("PASS 390px layout, touch controls, reduced-motion still frames")
    page.context.close()

    page = make_page(viewport={"width": 1024, "height": 720}, reduced_motion="reduce")
    page.route("**/vendor/three/three.module.min.js", lambda route: route.abort())
    open_scene(page, "canvas")
    canvas = page.locator("#scene canvas")
    stage = page.locator(".stage")
    before = canvas.screenshot()
    box = canvas.bounding_box()
    page.mouse.move(box["x"] + box["width"] * .45, box["y"] + box["height"] * .5)
    page.mouse.down()
    page.mouse.move(box["x"] + box["width"] * .65, box["y"] + box["height"] * .5, steps=6)
    page.mouse.up()
    assert canvas.screenshot() != before
    page.locator("#scatter").click()
    expect(stage).to_have_attribute("data-mode", "nebula")
    print("PASS canvas fallback and drag rotation")
    page.context.close()

    page = make_page(viewport={"width": 1024, "height": 720}, reduced_motion="reduce")
    page.add_init_script(FAKE_STREAM)
    page.route("**/vision_bundle.mjs", lambda route: route.fulfill(
        status=200, content_type="text/javascript", body=SIMULATED_MODEL))
    open_scene(page, expected_renderer)
    assert page.evaluate("window.cameraCalls") == 0
    page.locator("#camera-button").click()
    expect(page.locator("#camera-status")).to_have_text("手势识别已开启")
    page.evaluate("window.simulatedGesture = 'Open_Palm'")
    expect(page.locator("#gesture-status")).to_have_text("检测到张掌")
    expect(page.locator(".stage")).to_have_attribute("data-mode", "nebula")
    page.evaluate("window.simulatedGesture = 'Closed_Fist'")
    expect(page.locator("#gesture-status")).to_have_text("检测到握拳")
    expect(page.locator(".stage")).to_have_attribute("data-mode", "tree")
    page.locator("#camera-button").click()
    assert page.evaluate("window.syntheticTrack.readyState === 'ended'")
    assert page.locator("#camera-video").evaluate("video => video.srcObject === null")
    expect(page.locator("#camera-preview")).to_be_hidden()
    print("PASS simulated Open_Palm / Closed_Fist through camera loop, track stops on close")
    page.context.close()

    page = make_page(viewport={"width": 1024, "height": 720}, reduced_motion="reduce")
    page.add_init_script(FAKE_STREAM)
    page.route("**/gesture_recognizer.task", lambda route: route.abort())
    open_scene(page, expected_renderer)
    page.locator("#camera-button").click()
    expect(page.locator("#camera-status")).to_have_text("手势模型不可用", timeout=25000)
    assert page.evaluate("window.syntheticTrack.readyState === 'ended'")
    page.locator("#scatter").click()
    expect(page.locator(".stage")).to_have_attribute("data-mode", "nebula")
    print("PASS failed model releases its stream and manual controls stay available")
    page.context.close()

    page = make_page(viewport={"width": 1024, "height": 720}, reduced_motion="reduce")
    page.add_init_script(FAKE_STREAM)
    for path, mime in [
        ("", "text/html"),
        ("style.css", "text/css"),
        ("app.mjs", "text/javascript"),
        ("vendor/three/three.module.min.js", "text/javascript"),
        ("vendor/three/three.core.min.js", "text/javascript"),
        ("vendor/mediapipe/vision_bundle.mjs", "text/javascript"),
        ("vendor/mediapipe/wasm/vision_wasm_internal.js", "text/javascript"),
        ("vendor/mediapipe/wasm/vision_wasm_internal.wasm", "application/wasm"),
        ("vendor/mediapipe/wasm/vision_wasm_nosimd_internal.js", "text/javascript"),
        ("vendor/mediapipe/wasm/vision_wasm_nosimd_internal.wasm", "application/wasm"),
        ("vendor/mediapipe/gesture_recognizer.task", "application/octet-stream"),
    ]:
        response = page.request.head(url + path)
        assert response.ok and response.headers["content-type"].startswith(mime), path
        assert int(response.headers["content-length"]) > 0, path
    assert page.request.get(url + "tests/gesture.test.mjs").status == 404
    assert page.request.post(url).status == 405
    assert page.request.get(url, headers={"Host": "example.invalid"}).status == 403
    assets = []
    page.on("response", lambda res: assets.append(res.url) if res.ok else None)
    open_scene(page, expected_renderer)
    page.locator("#camera-button").click()
    expect(page.locator("#camera-status")).to_have_text("手势识别已开启", timeout=25000)
    page.wait_for_timeout(900)
    expect(page.locator("#camera-status")).to_have_text("手势识别已开启")
    expect(page.locator(".stage")).to_have_attribute("data-mode", "tree")
    assert any(item.endswith(".wasm") for item in assets)
    assert any(item.endswith(".task") for item in assets)
    page.locator("#camera-button").click()
    assert page.evaluate("window.syntheticTrack.readyState === 'ended'")
    assert not unexpected_network, unexpected_network
    assert not js_errors, js_errors
    print("PASS localhost assets/MIME, real local WASM and model on generated frames, no external requests")
    page.context.close()


@contextmanager
def local_server():
    server = Path(__file__).resolve().parent.parent / "server.mjs"
    process = subprocess.Popen(
        ["node", str(server), "--port=0"], stdout=subprocess.PIPE, text=True,
        encoding="utf-8", creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    try:
        line = process.stdout.readline()
        start = line.find("http://localhost:")
        if start < 0:
            raise RuntimeError(f"Local server did not report a URL: {line!r}")
        yield line[start:].strip()
    finally:
        process.terminate()
        process.wait(timeout=5)
        process.stdout.close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--url")
    parser.add_argument("--browser", default="msedge")
    parser.add_argument("--renderer", default="webgl", choices=("webgl", "canvas"))
    parser.add_argument("--previews", type=Path)
    args = parser.parse_args()
    if args.previews:
        args.previews.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel=args.browser, headless=True, args=[
            "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
        ])
        if args.url:
            run(browser, args.url.rstrip("/") + "/", args.previews, args.renderer)
        else:
            with local_server() as url:
                run(browser, url, args.previews, args.renderer)
        browser.close()


if __name__ == "__main__":
    main()
