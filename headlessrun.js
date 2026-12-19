const path = require("node:path");
process.env.PUPPETEER_CACHE_DIR = path.join(__dirname, "puppeteer-cache");
const puppeteer = require("puppeteer");

const VIDEO_ID = process.env.YOUTUBE_VIDEO_ID || "eqRWmO4OjWo";
const RUN_MINUTES = Math.max(1, Math.min(55, Number(process.env.HEADLESSRUN_MINUTES) || 10));
const BASE_URL = process.env.RENDER_EXTERNAL_URL || "https://zhong-vs-fede.onrender.com";
const RUN_MODE = process.env.HEADLESSRUN_MODE === "direct-iframe" ? "direct-iframe" : "iframe-api";
const EMBED_PAGE_URL = BASE_URL.replace(/\/+$/, "") + (RUN_MODE === "direct-iframe" ? "/headlessrun-direct-test" : "/headlessrun-test");
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function main() {
  let browser;
  console.log("[START] Launching one Chromium browser with the official YouTube embedded player.");
  console.log("[TEST MODE]", RUN_MODE);
  console.log("[CONFIG]", JSON.stringify({ videoId: VIDEO_ID, runMinutes: RUN_MINUTES, embedPage: EMBED_PAGE_URL, embedOrigin: new URL(EMBED_PAGE_URL).origin }));

  try {
    browser = await puppeteer.launch({
      headless: true,
      protocolTimeout: 30000,
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-dev-shm-usage",
        "--disable-gpu",
        "--no-first-run",
        "--disable-default-apps",
        "--disable-extensions"
      ]
    });

    console.log("[BROWSER]", JSON.stringify({ version: await browser.version() }));
    const page = await browser.newPage();
    page.setDefaultTimeout(45000);
    page.on("pageerror", error => console.error("[PAGE ERROR]", safeText(error.stack || error.message, 1200)));

    const diagnosticCounts = { googlevideoRequests: 0, googlevideoResponses: 0, googlevideoFailures: 0, googlevideoStatuses: {} };
    let googlevideoRequestLogs = 0;
    let googlevideoResponseLogs = 0;
    let googlevideoFailureLogs = 0;

    const getDiagnosticUrl = rawUrl => {
      try {
        const parsed = new URL(rawUrl);
        const host = parsed.hostname.toLowerCase();
        const isGoogleVideo = host.endsWith(".googlevideo.com");
        if (isGoogleVideo) {
          for (const key of [...parsed.searchParams.keys()]) {
            if (/^(ip|sig|lsig|spc|n|cpn|pot|lsparams|sparams|expire|ei|mt)$/i.test(key)) {
              parsed.searchParams.set(key, "[redacted]");
            }
          }
        }
        return { url: parsed.toString(), host, isGoogleVideo };
      } catch {
        return { url: rawUrl, host: "", isGoogleVideo: false };
      }
    };

    const safeText = (value, max = 500) => {
      if (typeof value !== "string") return null;
      return value.replace(/[\r\n\t]+/g, " ").slice(0, max);
    };

    const summarizePlayerRequest = request => {
      try {
        const body = JSON.parse(request.postData() || "{}");
        const context = body.context || {};
        const client = context.client || {};
        const playback = body.playbackContext?.contentPlaybackContext || {};
        return {
          videoId: body.videoId || null,
          client: {
            clientName: client.clientName || null,
            clientVersion: client.clientVersion || null,
            clientScreen: client.clientScreen || null,
            platform: client.platform || null,
            osName: client.osName || null,
            osVersion: client.osVersion || null,
            browserName: client.browserName || null,
            browserVersion: client.browserVersion || null,
            hl: client.hl || null,
            gl: client.gl || null
          },
          playbackContext: {
            signatureTimestampPresent: Number.isFinite(playback.signatureTimestamp),
            refererPresent: !!playback.referer
          },
          requestFlags: {
            contentCheckOk: body.contentCheckOk ?? null,
            racyCheckOk: body.racyCheckOk ?? null,
            playbackContextPresent: !!body.playbackContext
          }
        };
      } catch (error) {
        return { parseError: safeText(error.message, 200), bodyPresent: !!request.postData() };
      }
    };

    const summarizePlayerResponse = data => {
      const status = data.playabilityStatus || {};
      const video = data.videoDetails || {};
      const streaming = data.streamingData || {};
      const formats = [...(streaming.formats || []), ...(streaming.adaptiveFormats || [])];
      const errorScreen = status.errorScreen || {};
      const rendererTexts = [];
      const collectTexts = (value, depth = 0) => {
        if (depth > 6 || value == null || rendererTexts.length >= 12) return;
        if (typeof value === "string") return;
        if (Array.isArray(value)) {
          for (const item of value) collectTexts(item, depth + 1);
          return;
        }
        if (typeof value !== "object") return;
        if (value.simpleText) rendererTexts.push(safeText(value.simpleText, 250));
        if (Array.isArray(value.runs)) {
          for (const run of value.runs) if (run?.text) rendererTexts.push(safeText(run.text, 250));
        }
        for (const [key, child] of Object.entries(value)) {
          if (key === "playabilityStatus" || key === "videoDetails") continue;
          collectTexts(child, depth + 1);
        }
      };
      collectTexts(errorScreen);
      const reasons = [
        status.reason,
        ...(status.messages || []),
        ...rendererTexts
      ].filter(Boolean).map(value => safeText(value, 250));
      const mimeTypes = [...new Set(formats.map(format => format.mimeType).filter(Boolean).map(value => safeText(value, 120)))];
      return {
        playabilityStatus: {
          status: status.status || null,
          reason: safeText(status.reason, 500),
          messages: (status.messages || []).slice(0, 8).map(value => safeText(value, 250)),
          playableInEmbed: status.playableInEmbed ?? null,
          contextParamsPresent: !!status.contextParams,
          errorScreenText: [...new Set(reasons)].slice(0, 12)
        },
        videoDetails: {
          videoId: video.videoId || null,
          title: safeText(video.title, 250),
          lengthSeconds: video.lengthSeconds || null,
          isLiveContent: video.isLiveContent ?? null,
          isPrivate: video.isPrivate ?? null,
          isUnlisted: video.isUnlisted ?? null
        },
        streamingData: {
          present: !!data.streamingData,
          expiresInSeconds: streaming.expiresInSeconds || null,
          formatCount: (streaming.formats || []).length,
          adaptiveFormatCount: (streaming.adaptiveFormats || []).length,
          mimeTypes,
          sampleFormats: formats.slice(0, 8).map(format => ({
            itag: format.itag ?? null,
            mimeType: safeText(format.mimeType, 120),
            bitrate: format.bitrate ?? null,
            width: format.width ?? null,
            height: format.height ?? null,
            audioQuality: format.audioQuality || null,
            hasUrl: !!format.url,
            hasCipher: !!(format.signatureCipher || format.cipher)
          }))
        },
        captions: {
          tracklistPresent: !!data.captions?.playerCaptionsTracklistRenderer,
          trackCount: data.captions?.playerCaptionsTracklistRenderer?.captionTracks?.length || 0
        },
        responseSections: {
          playerConfigPresent: !!data.playerConfig,
          microformatPresent: !!data.microformat,
          playabilityStatusKeys: Object.keys(status)
        }
      };
    };

    const isYouTubeDiagnosticRequest = rawUrl => {
      try {
        const parsed = new URL(rawUrl);
        const host = parsed.hostname.toLowerCase();
        const pathname = parsed.pathname;
        return (
          (host === "www.youtube.com" && (
            pathname.startsWith("/embed/") ||
            pathname === "/iframe_api" ||
            pathname.startsWith("/youtubei/v1/player")
          )) ||
          (host === "www.youtube-nocookie.com" && pathname.startsWith("/embed/"))
        );
      } catch {
        return false;
      }
    };

    page.on("request", request => {
      const details = getDiagnosticUrl(request.url());
      if (!isYouTubeDiagnosticRequest(request.url()) && !details.isGoogleVideo) return;
      const headers = request.headers();
      const parsedRequestUrl = new URL(request.url());
      if (parsedRequestUrl.hostname.toLowerCase() === "www.youtube.com" && parsedRequestUrl.pathname.startsWith("/embed/")) {
        let refererOrigin = null;
        try {
          refererOrigin = headers.referer ? new URL(headers.referer).origin : null;
        } catch {}
        const expectedOrigin = new URL(EMBED_PAGE_URL).origin;
        console.log("[YT IFRAME REFERER]", JSON.stringify({
          present: !!headers.referer,
          origin: refererOrigin,
          expectedOrigin,
          matchesExpectedOrigin: refererOrigin === expectedOrigin
        }));
      }
      const record = {
        method: request.method(),
        resourceType: request.resourceType(),
        url: details.url,
        referer: headers.referer || null,
        origin: headers.origin || null,
        ...(new URL(request.url()).pathname.startsWith("/youtubei/v1/player")
          ? { playerRequest: summarizePlayerRequest(request) }
          : {})
      };

      if (details.isGoogleVideo) {
        diagnosticCounts.googlevideoRequests++;
        if (googlevideoRequestLogs < 20) {
          googlevideoRequestLogs++;
          console.log("[GOOGLEVIDEO REQUEST]", JSON.stringify(record));
        }
      } else {
        console.log("[YT REQUEST]", JSON.stringify(record));
      }
    });

    page.on("response", async response => {
      const details = getDiagnosticUrl(response.url());
      if (!isYouTubeDiagnosticRequest(response.url()) && !details.isGoogleVideo) return;
      const headers = response.headers();
      const selectedHeaders = {};
      for (const name of ["content-type", "content-length", "content-range", "accept-ranges", "server", "via", "age", "x-youtube-request-id", "x-guploader-uploadid"]) {
        if (headers[name] !== undefined) selectedHeaders[name] = headers[name];
      }
      for (const [name, value] of Object.entries(headers)) {
        if (/(request|trace|error|correlation).*(id|key)|^(x-)?(request|trace|error|correlation)[-_]?(id|key)$/i.test(name)) {
          selectedHeaders[name] = value;
        }
      }
      const record = { status: response.status(), url: details.url, headers: selectedHeaders };
      if (details.isGoogleVideo) {
        diagnosticCounts.googlevideoResponses++;
        const status = String(response.status());
        diagnosticCounts.googlevideoStatuses[status] = (diagnosticCounts.googlevideoStatuses[status] || 0) + 1;
        if (googlevideoResponseLogs < 20) {
          googlevideoResponseLogs++;
          console.log("[GOOGLEVIDEO RESPONSE]", JSON.stringify(record));
        }
      } else {
        console.log("[YT RESPONSE]", JSON.stringify(record));
        if (new URL(response.url()).pathname.startsWith("/youtubei/v1/player")) {
          try {
            const body = await response.json();
            console.log("[YT PLAYER API BODY]", JSON.stringify({
              status: response.status(),
              summary: summarizePlayerResponse(body)
            }));
          } catch (error) {
            console.log("[YT PLAYER API BODY]", JSON.stringify({
              status: response.status(),
              parseError: safeText(error.message, 300),
              contentType: headers["content-type"] || null
            }));
          }
        }
      }
    });

    let browserConsoleLogs = 0;
    page.on("console", message => {
      if (!["error", "warning"].includes(message.type()) || browserConsoleLogs >= 30) return;
      browserConsoleLogs++;
      console.log("[BROWSER CONSOLE]", JSON.stringify({
        type: message.type(),
        text: safeText(message.text(), 600),
        location: message.location()?.url ? getDiagnosticUrl(message.location().url).url : null
      }));
    });

    page.on("requestfailed", request => {
      const details = getDiagnosticUrl(request.url());
      if (!isYouTubeDiagnosticRequest(request.url()) && !details.isGoogleVideo) return;
      const record = {
        method: request.method(),
        resourceType: request.resourceType(),
        url: details.url,
        error: request.failure()?.errorText || null
      };
      if (details.isGoogleVideo) {
        diagnosticCounts.googlevideoFailures++;
        if (googlevideoFailureLogs < 20) {
          googlevideoFailureLogs++;
          console.log("[GOOGLEVIDEO REQUEST FAILED]", JSON.stringify(record));
        }
      } else {
        console.log("[YT REQUEST FAILED]", JSON.stringify(record));
      }
    });

    const token = process.env.STREAM_CONTROL_TOKEN;
    if (!token) throw new Error("STREAM_CONTROL_TOKEN is missing; cannot open the protected Render page as the embed host.");
    await page.authenticate({ username: "headlessrun", password: token });

    await page.exposeFunction("__headlessLog", data => {
      console.log("[YOUTUBE EMBED]", JSON.stringify(data));
    });

    const response = await page.goto(EMBED_PAGE_URL, { waitUntil: "domcontentloaded", timeout: 60000 });
    console.log("[HOST PAGE]", JSON.stringify({ status: response?.status() ?? null, url: page.url() }));
    if (!response?.ok()) throw new Error("Could not open the authenticated YouTube embed test page.");

    let initial;
    if (RUN_MODE === "direct-iframe") {
      await page.waitForFunction(() => window.__directIframeLoaded === true || window.__directIframeError !== null, { timeout: 60000 }).catch(() => {});
      initial = await page.evaluate(() => {
        const iframe = document.querySelector("#direct-player");
        return {
          ready: window.__directIframeLoaded === true,
          error: window.__directIframeError,
          mode: "direct-iframe",
          pageOrigin: window.location.origin,
          pageUrl: window.location.href,
          userAgent: navigator.userAgent,
          iframeUrl: iframe?.src || null,
          iframeTitle: iframe?.title || null
        };
      });
      console.log("[DIRECT IFRAME INITIAL]", JSON.stringify(initial));
      if (!initial.ready) throw new Error("The direct YouTube iframe did not finish loading.");
    } else {
      await page.waitForFunction(() => window.__ytReady === true || window.__ytError !== null, { timeout: 60000 }).catch(() => {});
      initial = await page.evaluate(() => {
        const iframe = document.querySelector("#player iframe");
        return {
          ready: window.__ytReady,
          error: window.__ytError,
          playerExists: !!window.__ytPlayer,
          pageOrigin: window.location.origin,
          pageUrl: window.location.href,
          userAgent: navigator.userAgent,
          iframeUrl: iframe?.src || null,
          iframeTitle: iframe?.title || null
        };
      });
      console.log("[EMBED INITIAL]", JSON.stringify(initial));
      if (!initial.ready) throw new Error("The official embedded player did not become ready.");
    }

    const deadline = Date.now() + RUN_MINUTES * 60000;
    while (Date.now() < deadline && !page.isClosed()) {
      await sleep(10000);
      const state = RUN_MODE === "direct-iframe"
        ? await page.evaluate(() => ({
            available: true,
            mode: "direct-iframe",
            iframeLoaded: window.__directIframeLoaded === true,
            iframeError: window.__directIframeError
          }))
        : await page.evaluate(() => {
            const player = window.__ytPlayer;
            if (!player || typeof player.getPlayerState !== "function") return { available: false };
            const code = player.getPlayerState();
            const names = { "-1": "unstarted", 0: "ended", 1: "playing", 2: "paused", 3: "buffering", 5: "cued" };
            return {
              available: true,
              state: names[code] || "unknown",
              stateCode: code,
              currentTime: Number(player.getCurrentTime()) || 0,
              duration: Number(player.getDuration()) || 0,
              videoId: player.getVideoData()?.video_id || null
            };
          });
      const status = {
        ...state,
        googlevideoRequests: diagnosticCounts.googlevideoRequests,
        googlevideoResponses: diagnosticCounts.googlevideoResponses,
        googlevideoFailures: diagnosticCounts.googlevideoFailures
      };
      console.log(RUN_MODE === "direct-iframe" ? "[DIRECT IFRAME STATUS]" : "[EMBED STATUS]", JSON.stringify(status));
      if (state.state === "ended") break;
    }
    console.log("[GOOGLEVIDEO SUMMARY]", JSON.stringify(diagnosticCounts));
    console.log("[DONE] Embedded-player diagnostic finished.");
  } catch (error) {
    console.error("[FATAL]", error.stack || error.message || String(error));
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close().catch(error => console.error("[CLOSE]", error.message));
  }
}

main();
