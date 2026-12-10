"""Exercise the local page without opening a camera or contacting the Internet."""
import argparse
from contextlib import contextmanager
import json
import os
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
    const image = window.fixtureImages?.[window.syntheticHand];
    if (image) {
      const scale = Math.min(canvas.width / image.width, canvas.height / image.height);
      const width = image.width * scale;
      const height = image.height * scale;
      ctx.drawImage(image, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
    }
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
        const { gesture, score = .96, hands = 1, costs = [], points = [] } = window.simulatedReading ?? {};
        if (!gesture) return { gestures: [], landmarks: [] };
        const samples = (window.simulatedTimes ??= []);
        const start = performance.now();
        const cost = costs.length ? costs[samples.length % costs.length] : 0;
        samples.push(start);
        while (performance.now() - start < cost) { /* Simulate slow synchronous CPU inference. */ }
        return { gestures: [[{categoryName: gesture, score}]], landmarks: Array.from({length: hands}, () => points) };
      },
      close() {},
    };
  }
};
"""


def run(browser, url, previews, expected_renderer, inspect_cgi_fist):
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
    expect(page.locator("#gesture-status")).to_contain_text("未看到手")
    page.evaluate("window.simulatedReading = { gesture: 'Open_Palm', score: .52 }")
    expect(page.locator("#gesture-status")).to_contain_text("手势不清晰")
    page.wait_for_timeout(720)
    expect(page.locator(".stage")).to_have_attribute("data-mode", "tree")
    page.evaluate("window.simulatedReading = { gesture: 'Open_Palm', hands: 2 }")
    expect(page.locator("#gesture-status")).to_contain_text("检测到多只手")
    page.wait_for_timeout(720)
    expect(page.locator(".stage")).to_have_attribute("data-mode", "tree")
    page.evaluate("""() => {
      window.simulatedTimes = [];
      window.simulatedReading = { gesture: 'Open_Palm', costs: [210, 270, 230] };
    }""")
    expect(page.locator(".stage")).to_have_attribute("data-mode", "nebula")
    expect(page.locator("#gesture-status")).to_contain_text("已确认张掌")
    cadence = page.evaluate("simulatedTimes.slice(0, 3)")
    assert len(cadence) == 3 and min(b - a for a, b in zip(cadence, cadence[1:])) > 180, cadence
    page.evaluate("window.simulatedReading = { gesture: 'Closed_Fist', costs: [240, 210, 280] }")
    expect(page.locator(".stage")).to_have_attribute("data-mode", "tree")
    expect(page.locator("#gesture-status")).to_contain_text("已确认握拳")
    points = json.loads((Path(__file__).parent / "fixtures" / "synthetic-open-palm.json").read_text())
    page.evaluate("""points => {
      const obscured = points.slice(0, -1);
      window.simulatedReading = { gesture: 'Open_Palm', score: .52, points: obscured };
    }""", points)
    expect(page.locator("#gesture-status")).to_contain_text("手势不清晰")
    page.wait_for_timeout(980)
    expect(page.locator(".stage")).to_have_attribute("data-mode", "tree")
    page.evaluate("points => { window.simulatedReading = { gesture: 'Closed_Fist', score: .64, points }; }", points)
    expect(page.locator("#gesture-status")).to_contain_text("关键点像张掌")
    expect(page.locator("#gesture-score")).to_have_text("候选 握拳 64%")
    expect(page.locator(".stage")).to_have_attribute("data-mode", "nebula")
    expect(page.locator("#gesture-status")).to_contain_text("已确认张掌（关键点）")
    page.locator("#camera-button").click()
    assert page.evaluate("window.syntheticTrack.readyState === 'ended'")
    assert page.locator("#camera-video").evaluate("video => video.srcObject === null")
    expect(page.locator("#camera-preview")).to_be_hidden()
    print("PASS slow synchronous inference, no-hand/weak/multiple feedback, both gestures, track stops on close")
    print("PASS weak palm ignored with missing keypoints and confirmed with clear synthetic keypoints")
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

    run_fixture_gestures(browser, url, inspect_cgi_fist)


def run_fixture_gestures(browser, url, inspect_cgi_fist=False):
    fixtures = Path(__file__).parent / "fixtures"
    context = browser.new_context(
        viewport={"width": 1024, "height": 720}, reduced_motion="reduce", service_workers="block")
    traffic = []

    def route_request(route):
        path = urlparse(route.request.url)
        if path.hostname not in ("localhost", "127.0.0.1"):
            traffic.append(route.request.url)
            route.abort()
        elif path.path in ("/fixtures/open-palm.png", "/fixtures/closed-fist.png"):
            route.fulfill(path=str(fixtures / path.path.rsplit("/", 1)[-1]), content_type="image/png")
        else:
            route.continue_()

    context.route("**/*", route_request)
    page = context.new_page()
    page.add_init_script(FAKE_STREAM)
    assert page.goto(url, wait_until="networkidle").ok
    page.evaluate("""async (names) => {
      const { GestureRecognizer } = await import('/vendor/mediapipe/vision_bundle.mjs');
      const recognize = GestureRecognizer.prototype.recognizeForVideo;
      window.recognitionTrace = [];
      GestureRecognizer.prototype.recognizeForVideo = function (video, now) {
        const start = performance.now();
        const result = recognize.call(this, video, now);
        window.recognitionTrace.push({
          sample: window.syntheticHand,
          labels: result.gestures.map(group => group[0]?.categoryName),
          scores: result.gestures.map(group => group[0]?.score),
          processingMs: Math.round(performance.now() - start),
          sampleMs: Math.round(now),
        });
        if (window.lowerPalmConfidence && result.gestures[0]?.[0]?.categoryName === 'Open_Palm') {
          return { ...result, gestures: [[{ ...result.gestures[0][0], score: .52 }]] };
        }
        return result;
      };
      window.fixtureImages = {};
      await Promise.all(names.map(async name => {
        const image = new Image();
        image.src = '/fixtures/' + name + '.png';
        await image.decode();
        window.fixtureImages[name] = image;
      }));
      window.syntheticHand = 'open-palm';
    }""", ["open-palm", "closed-fist"] if inspect_cgi_fist else ["open-palm"])
    assert page.evaluate("cameraCalls") == 0
    page.locator("#camera-button").click()
    expect(page.locator("#camera-status")).to_have_text("手势识别已开启", timeout=24000)
    try:
        expect(page.locator(".stage")).to_have_attribute("data-mode", "nebula", timeout=9000)
        expect(page.locator("#gesture-status")).to_contain_text("已确认张掌")
        if inspect_cgi_fist:
            page.evaluate("window.syntheticHand = 'closed-fist'")
            page.wait_for_timeout(1400)
    finally:
        trace = page.evaluate("recognitionTrace")
        palm = [item for item in trace if item.get("sample") == "open-palm"]
        print(f"TRACE open-palm: {palm[:7]}", flush=True)
        if inspect_cgi_fist:
            fist = [item for item in trace if item.get("sample") == "closed-fist"]
            print(f"EXPERIMENT CGI fist (classification only): {fist[:8]}", flush=True)
    assert any(item["labels"] == ["Open_Palm"] and .65 <= item["scores"][0] < .75 for item in palm)
    page.locator("#camera-button").click()
    assert page.evaluate("syntheticTrack.readyState === 'ended'")
    page.locator("#gather").click()
    page.evaluate("""() => {
      window.syntheticHand = 'open-palm';
      window.lowerPalmConfidence = true;
    }""")
    page.locator("#camera-button").click()
    expect(page.locator("#camera-status")).to_have_text("手势识别已开启", timeout=24000)
    expect(page.locator("#gesture-status")).to_contain_text("关键点像张掌", timeout=5500)
    expect(page.locator(".stage")).to_have_attribute("data-mode", "nebula", timeout=8000)
    expect(page.locator("#gesture-status")).to_contain_text("已确认张掌（关键点）")
    page.locator("#camera-button").click()
    assert page.evaluate("syntheticTrack.readyState === 'ended'")
    assert not traffic, traffic
    context.close()
    print("PASS real local MediaPipe classifies the licensed CGI palm below the old cutoff and switches to nebula")
    print("PASS real MediaPipe CGI landmarks also switch to nebula with model score forced to .52")


@contextmanager
def local_server(use_launcher=False):
    server = Path(__file__).resolve().parent.parent / "server.mjs"
    environment = None
    command = ["node", str(server), "--port=0"]
    if use_launcher:
        if os.name != "nt":
            raise RuntimeError("The double-click launcher requires Windows")
        launcher = server.parent / "双击启动.cmd"
        system_root = Path(os.environ["SystemRoot"])
        cmd = system_root / "System32" / "cmd.exe"
        command = f'"{cmd}" /d /s /c ""{launcher}" --no-open"'
        environment = dict(os.environ)
        environment["PATH"] = str(system_root / "System32")
    process = subprocess.Popen(
        command, stdout=subprocess.PIPE, text=True, env=environment,
        encoding="utf-8", creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    try:
        line = process.stdout.readline()
        start = line.find("http://localhost:")
        if start < 0:
            raise RuntimeError(f"Local server did not report a URL: {line!r}")
        if use_launcher:
            print("PASS Windows launcher starts successfully with no Node on PATH", flush=True)
        yield line[start:].strip()
    finally:
        if use_launcher and process.poll() is None:
            subprocess.run([str(system_root / "System32" / "taskkill.exe"),
                            "/pid", str(process.pid), "/t", "/f"], capture_output=True,
                           creationflags=subprocess.CREATE_NO_WINDOW, check=True)
        elif process.poll() is None:
            process.terminate()
        process.wait(timeout=5)
        process.stdout.close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--url")
    parser.add_argument("--browser", default="msedge")
    parser.add_argument("--renderer", default="webgl", choices=("webgl", "canvas"))
    parser.add_argument("--previews", type=Path)
    parser.add_argument("--launcher", action="store_true", help="start via the Windows double-click .cmd")
    parser.add_argument("--only-hand-fixtures", action="store_true", help="run only the real-model palm check")
    parser.add_argument("--inspect-cgi-fist", action="store_true", help="also print the CGI fist experiment without expecting a match")
    args = parser.parse_args()
    if args.previews:
        args.previews.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel=args.browser, headless=True, args=[
            "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
        ])
        def check(url):
            if args.only_hand_fixtures:
                run_fixture_gestures(browser, url, args.inspect_cgi_fist)
            else:
                run(browser, url, args.previews, args.renderer, args.inspect_cgi_fist)

        if args.url:
            check(args.url.rstrip("/") + "/")
        else:
            with local_server(args.launcher) as url:
                check(url)
        browser.close()


if __name__ == "__main__":
    main()
