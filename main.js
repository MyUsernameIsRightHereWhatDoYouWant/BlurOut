const canvas = document.getElementById("canvas");
const ctx = canvas.getContext("2d");
const placeholder = document.getElementById("placeholder");
const statusEl = document.getElementById("status");
const intensityEl = document.getElementById("intensity");
const passEl = document.getElementById("vaultPass");

let baseImg = null;
let regions = [];
let mode = "blur";
let dragging = false;
let startX = 0, startY = 0, curX = 0, curY = 0;

document.querySelectorAll(".mode-btn").forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll(".mode-btn").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    mode = btn.dataset.mode;
  };
});

function loadImage(src) {
  const img = new Image();
  img.onload = () => {
    baseImg = img;
    regions = [];
    canvas.width = img.width;
    canvas.height = img.height;
    placeholder.style.display = "none";
    canvas.style.display = "block";
    render();
    statusEl.textContent = `Loaded ${img.width}x${img.height}px. Drag to redact.`;
  };
  img.src = src;
}

async function handleAnyFile(file) {
  if (!file) return;
  if (file.name.endsWith(".blurout")) {
    await unlockVaultFile(file);
  } else if (file.type.startsWith("image/")) {
    loadImage(URL.createObjectURL(file));
  }
}

document.getElementById("fileInput").onchange = e => handleAnyFile(e.target.files[0]);
document.getElementById("decryptInput").onchange = e => handleAnyFile(e.target.files[0]);

window.addEventListener("paste", e => {
  for (const item of e.clipboardData.items) {
    if (item.type.startsWith("image/")) loadImage(URL.createObjectURL(item.getAsFile()));
  }
});

const dropZone = document.getElementById("dropZone");
dropZone.ondragover = e => e.preventDefault();
dropZone.ondrop = e => {
  e.preventDefault();
  if (e.dataTransfer.files.length) handleAnyFile(e.dataTransfer.files[0]);
};

function getCoords(e) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (e.clientX - rect.left) * (canvas.width / rect.width),
    y: (e.clientY - rect.top) * (canvas.height / rect.height)
  };
}

canvas.onmousedown = e => {
  if (!baseImg) return;
  dragging = true;
  const p = getCoords(e);
  startX = curX = p.x;
  startY = curY = p.y;
};

canvas.onmousemove = e => {
  if (!dragging) return;
  const p = getCoords(e);
  curX = p.x;
  curY = p.y;
  render(true);
};

canvas.onmouseup = () => {
  if (!dragging) return;
  dragging = false;
  const x = Math.min(startX, curX), y = Math.min(startY, curY);
  const w = Math.abs(curX - startX), h = Math.abs(curY - startY);
  if (w > 4 && h > 4) regions.push({ x, y, w, h, mode, val: +intensityEl.value });
  render(false);
};

function smoothBlurRegion(rx, ry, rw, rh, radius) {
  const x = Math.max(0, Math.floor(rx));
  const y = Math.max(0, Math.floor(ry));
  const w = Math.min(canvas.width - x, Math.floor(rw));
  const h = Math.min(canvas.height - y, Math.floor(rh));
  if (w <= 1 || h <= 1) return;

  const imgData = ctx.getImageData(x, y, w, h);
  const src = imgData.data;
  const tmp = new Uint8ClampedArray(src.length);
  const r = Math.max(2, Math.min(40, Math.floor(radius)));

  for (let pass = 0; pass < 3; pass++) {
    for (let row = 0; row < h; row++) {
      for (let col = 0; col < w; col++) {
        let rr = 0, gg = 0, bb = 0, aa = 0, count = 0;
        const cMin = Math.max(0, col - r);
        const cMax = Math.min(w - 1, col + r);
        for (let k = cMin; k <= cMax; k++) {
          const idx = (row * w + k) * 4;
          rr += src[idx]; gg += src[idx + 1]; bb += src[idx + 2]; aa += src[idx + 3];
          count++;
        }
        const outIdx = (row * w + col) * 4;
        tmp[outIdx] = rr / count;
        tmp[outIdx + 1] = gg / count;
        tmp[outIdx + 2] = bb / count;
        tmp[outIdx + 3] = aa / count;
      }
    }
    for (let col = 0; col < w; col++) {
      for (let row = 0; row < h; row++) {
        let rr = 0, gg = 0, bb = 0, aa = 0, count = 0;
        const rMin = Math.max(0, row - r);
        const rMax = Math.min(h - 1, row + r);
        for (let k = rMin; k <= rMax; k++) {
          const idx = (k * w + col) * 4;
          rr += tmp[idx]; gg += tmp[idx + 1]; bb += tmp[idx + 2]; aa += tmp[idx + 3];
          count++;
        }
        const outIdx = (row * w + col) * 4;
        src[outIdx] = rr / count;
        src[outIdx + 1] = gg / count;
        src[outIdx + 2] = bb / count;
        src[outIdx + 3] = aa / count;
      }
    }
  }
  ctx.putImageData(imgData, x, y);
}

function applyRegion(r) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(r.x, r.y, r.w, r.h);
  ctx.clip();
  if (r.mode === "black") {
    ctx.fillStyle = "#000000";
    ctx.fillRect(r.x, r.y, r.w, r.h);
  } else if (r.mode === "blur") {
    smoothBlurRegion(r.x, r.y, r.w, r.h, r.val);
  } else if (r.mode === "pixel") {
    const scale = Math.max(2, Math.floor(r.val / 2));
    const sw = Math.max(1, Math.floor(r.w / scale));
    const sh = Math.max(1, Math.floor(r.h / scale));
    const tmp = document.createElement("canvas");
    tmp.width = sw; tmp.height = sh;
    tmp.getContext("2d").drawImage(baseImg, r.x, r.y, r.w, r.h, 0, 0, sw, sh);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(tmp, 0, 0, sw, sh, r.x, r.y, r.w, r.h);
  }
  ctx.restore();
}

function render(preview = false) {
  if (!baseImg) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(baseImg, 0, 0);
  regions.forEach(applyRegion);
  if (preview) {
    const x = Math.min(startX, curX), y = Math.min(startY, curY);
    const w = Math.abs(curX - startX), h = Math.abs(curY - startY);
    ctx.strokeStyle = "#22c55e";
    ctx.lineWidth = Math.max(2, canvas.width / 400);
    ctx.strokeRect(x, y, w, h);
  }
}

document.getElementById("undoBtn").onclick = () => { regions.pop(); render(); };
document.getElementById("resetBtn").onclick = () => { regions = []; render(); };

window.addEventListener("keydown", e => {
  if (e.key === "Escape" && baseImg) {
    baseImg = null;
    regions = [];
    passEl.value = "";
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    canvas.style.display = "none";
    placeholder.style.display = "block";
    statusEl.textContent = "Panic-wiped canvas & password from memory.";
  }
});

document.getElementById("exportPngBtn").onclick = () => {
  if (!baseImg) return;
  const a = document.createElement("a");
  a.download = "blurout-redacted.png";
  a.href = canvas.toDataURL("image/png");
  a.click();
  statusEl.textContent = "Saved blurout-redacted.png locally.";
};

async function deriveKey(password, salt) {
  const enc = new TextEncoder();
  const keyMat = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 150000, hash: "SHA-256" },
    keyMat,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

document.getElementById("encryptSaveBtn").onclick = async () => {
  if (!baseImg) return alert("Open an image first.");
  const pass = passEl.value;
  if (!pass) return alert("Enter a vault password first.");
  statusEl.textContent = "Encrypting with AES-256-GCM...";
  canvas.toBlob(async blob => {
    const data = new Uint8Array(await blob.arrayBuffer());
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(pass, salt);
    const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, data));
    const out = new Uint8Array(28 + cipher.length);
    out.set(salt, 0); out.set(iv, 16); out.set(cipher, 28);
    const a = document.createElement("a");
    a.download = "vault-image.blurout";
    a.href = URL.createObjectURL(new Blob([out]));
    a.click();
    statusEl.textContent = "Encrypted & saved vault-image.blurout (AES-256-GCM).";
  }, "image/png");
};

async function unlockVaultFile(file) {
  const pass = passEl.value || prompt(`Unlock ${file.name} — enter vault password:`);
  if (!pass) return;
  try {
    const buf = new Uint8Array(await file.arrayBuffer());
    const key = await deriveKey(pass, buf.slice(0, 16));
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: buf.slice(16, 28) }, key, buf.slice(28));
    loadImage(URL.createObjectURL(new Blob([plain], { type: "image/png" })));
    statusEl.textContent = `Decrypted ${file.name} locally (press Esc anytime to panic-wipe).`;
  } catch {
    alert("Wrong password or corrupted .blurout file.");
  }
}
