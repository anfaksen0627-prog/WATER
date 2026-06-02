import { FaceLandmarker, FilesetResolver } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304/vision_bundle.mjs";

const video = document.getElementById("webcam");
const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");
const loadingLayer = document.getElementById("loadingLayer");
const loadingText = document.getElementById("loadingText");
const startButton = document.getElementById("startButton");
const quickStartButton = document.getElementById("quickStartButton");
const resetButton = document.getElementById("resetButton");
const difficultySelect = document.getElementById("difficulty");
const scoreEl = document.getElementById("score");
const bestScoreEl = document.getElementById("bestScore");
const livesEl = document.getElementById("lives");
const levelEl = document.getElementById("level");
const trackingBadge = document.getElementById("trackingBadge");
const roundMessage = document.getElementById("roundMessage");

const BEST_KEY = "jangheung-water-balloon-best";
const noseTipIndex = 1;
const difficulties = {
  easy: { spawn: 980, speed: 170, maxBalloons: 7, burst: 1 },
  normal: { spawn: 760, speed: 225, maxBalloons: 9, burst: 1 },
  hard: { spawn: 560, speed: 275, maxBalloons: 12, burst: 2 }
};

let faceLandmarker;
let running = false;
let cameraReady = false;
let lastVideoTime = -1;
let lastFrame = performance.now();
let lastSpawn = 0;
let score = 0;
let bestScore = Number(localStorage.getItem(BEST_KEY) || 0);
let lives = 3;
let level = 1;
let combo = 0;
let balloons = [];
let mushrooms = [];
let splashes = [];
let nose = null;
let messageTimer = 0;
let useFallbackTracking = false;
let gameStartedAt = 0;

bestScoreEl.textContent = bestScore;

function showMessage(text, ms = 1500) {
  roundMessage.textContent = text;
  roundMessage.classList.remove("hidden");
  clearTimeout(messageTimer);
  messageTimer = setTimeout(() => roundMessage.classList.add("hidden"), ms);
}

function setBadge(text, className) {
  trackingBadge.textContent = text;
  trackingBadge.className = `rounded-full px-3 py-1 text-xs font-black ${className}`;
}

function resizeCanvas() {
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.floor(rect.width * dpr));
  canvas.height = Math.max(1, Math.floor(rect.height * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function resetGameState() {
  score = 0;
  lives = 3;
  level = 1;
  combo = 0;
  balloons = [];
  mushrooms = [];
  splashes = [];
  updateHud();
}

function updateHud() {
  scoreEl.textContent = score;
  bestScoreEl.textContent = bestScore;
  livesEl.textContent = lives;
  levelEl.textContent = level;
}

async function setupCamera() {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" },
    audio: false
  });
  video.srcObject = stream;
  await new Promise((resolve) => {
    video.onloadedmetadata = resolve;
  });
  await video.play();
  cameraReady = true;
}

async function setupFaceLandmarker() {
  const fileset = await FilesetResolver.forVisionTasks("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304/wasm");
  faceLandmarker = await FaceLandmarker.createFromOptions(fileset, {
    baseOptions: {
      modelAssetPath: "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/latest/face_landmarker.task",
      delegate: "GPU"
    },
    runningMode: "VIDEO",
    numFaces: 1
  });
}

function setFallbackNose(event) {
  if (!useFallbackTracking) return;

  const rect = canvas.getBoundingClientRect();
  const point = event.touches?.[0] || event;
  nose = {
    x: point.clientX - rect.left,
    y: point.clientY - rect.top,
    radius: 9
  };
  setBadge("테스트 모드", "bg-sky-100 text-sky-800");
}

function createBalloon(isBonus = false) {
  const rect = canvas.getBoundingClientRect();
  const settings = difficulties[difficultySelect.value];
  const timeBoost = running ? Math.min(2.2, 1 + (performance.now() - gameStartedAt) / 45000) : 1;
  const levelBoost = (1 + level * 0.08) * timeBoost;
  const radius = isBonus ? 20 : Math.random() * 16 + 26;
  const side = ["top", "right", "bottom", "left"][Math.floor(Math.random() * 4)];
  let x = rect.width / 2;
  let y = rect.height / 2;
  let targetX = Math.random() * rect.width;
  let targetY = Math.random() * rect.height;

  if (side === "top") {
    x = Math.random() * rect.width;
    y = -radius - Math.random() * 70;
    targetY = rect.height + radius;
  } else if (side === "right") {
    x = rect.width + radius + Math.random() * 70;
    y = Math.random() * rect.height;
    targetX = -radius;
  } else if (side === "bottom") {
    x = Math.random() * rect.width;
    y = rect.height + radius + Math.random() * 70;
    targetY = -radius;
  } else {
    x = -radius - Math.random() * 70;
    y = Math.random() * rect.height;
    targetX = rect.width + radius;
  }

  const angle = Math.atan2(targetY - y, targetX - x);
  const speed = (settings.speed + Math.random() * 90) * levelBoost * (isBonus ? 0.72 : 1);

  balloons.push({
    x,
    y,
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    radius,
    drift: (Math.random() - 0.5) * 70,
    wobble: Math.random() * Math.PI * 2,
    color: isBonus ? "#67e8f9" : ["#38bdf8", "#22d3ee", "#0ea5e9", "#2dd4bf"][Math.floor(Math.random() * 4)],
    bonus: isBonus,
    entered: false,
    hit: false
  });
}

function createMushroom() {
  const rect = canvas.getBoundingClientRect();
  const side = ["top", "right", "bottom", "left"][Math.floor(Math.random() * 4)];
  const radius = 24;
  let x = rect.width / 2;
  let y = rect.height / 2;
  let targetX = Math.random() * rect.width;
  let targetY = Math.random() * rect.height;

  if (side === "top") {
    x = Math.random() * rect.width;
    y = -radius - Math.random() * 70;
    targetY = rect.height + radius;
  } else if (side === "right") {
    x = rect.width + radius + Math.random() * 70;
    y = Math.random() * rect.height;
    targetX = -radius;
  } else if (side === "bottom") {
    x = Math.random() * rect.width;
    y = rect.height + radius + Math.random() * 70;
    targetY = -radius;
  } else {
    x = -radius - Math.random() * 70;
    y = Math.random() * rect.height;
    targetX = rect.width + radius;
  }

  const angle = Math.atan2(targetY - y, targetX - x);
  const speed = 150 + Math.random() * 60 + level * 8;
  mushrooms.push({
    x,
    y,
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    radius,
    spin: Math.random() * Math.PI * 2,
    entered: false,
    eaten: false
  });
}

function makeSplash(x, y, color, count = 14) {
  for (let i = 0; i < count; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const power = Math.random() * 170 + 50;
    splashes.push({
      x,
      y,
      vx: Math.cos(angle) * power,
      vy: Math.sin(angle) * power,
      life: Math.random() * 0.42 + 0.28,
      maxLife: 0.7,
      radius: Math.random() * 5 + 2,
      color
    });
  }
}

function updateNose() {
  if (useFallbackTracking) return;
  if (!faceLandmarker || !cameraReady || video.currentTime === lastVideoTime) return;

  lastVideoTime = video.currentTime;
  const result = faceLandmarker.detectForVideo(video, performance.now());
  const landmark = result.faceLandmarks?.[0]?.[noseTipIndex];
  const rect = canvas.getBoundingClientRect();

  if (landmark) {
    nose = {
      x: (1 - landmark.x) * rect.width,
      y: landmark.y * rect.height,
      radius: 9
    };
    setBadge("코끝 추적 중", "bg-emerald-100 text-emerald-800");
  } else {
    nose = null;
    setBadge("얼굴 찾는 중", "bg-amber-100 text-amber-800");
  }
}

function updateGame(delta, now) {
  const rect = canvas.getBoundingClientRect();
  const settings = difficulties[difficultySelect.value];
  level = Math.max(1, Math.floor(score / 180) + 1);
  const seconds = running ? (now - gameStartedAt) / 1000 : 0;
  const crowdLevel = Math.floor(seconds / 12);
  const spawnDelay = Math.max(140, settings.spawn - level * 34 - crowdLevel * 42);
  const maxBalloons = settings.maxBalloons + level + crowdLevel * 2;

  if (running && now - lastSpawn > spawnDelay && balloons.length < maxBalloons) {
    const burstCount = Math.min(5, settings.burst + Math.floor(seconds / 18));
    for (let i = 0; i < burstCount && balloons.length < maxBalloons; i += 1) {
      createBalloon(Math.random() < 0.12);
    }
    if (Math.random() < 0.16 && mushrooms.length < 2) {
      createMushroom();
    }
    lastSpawn = now;
  }

  balloons.forEach((balloon) => {
    balloon.wobble += delta * 3;
    balloon.x += balloon.vx * delta + Math.sin(balloon.wobble) * balloon.drift * delta;
    balloon.y += balloon.vy * delta + Math.cos(balloon.wobble * 0.8) * balloon.drift * 0.35 * delta;
    if (!balloon.entered && balloon.x > 0 && balloon.x < rect.width && balloon.y > 0 && balloon.y < rect.height) {
      balloon.entered = true;
    }

    if (!balloon.hit && nose) {
      const dx = balloon.x - nose.x;
      const dy = balloon.y - nose.y;
      const distance = Math.hypot(dx, dy);
      if (distance < balloon.radius + nose.radius * 0.68) {
        balloon.hit = true;
        makeSplash(balloon.x, balloon.y, balloon.bonus ? "#a5f3fc" : "#bae6fd", balloon.bonus ? 18 : 24);
        if (balloon.bonus) {
          score += 55;
          lives = Math.min(5, lives + 1);
          showMessage("보너스 물방울! +55");
        } else {
          lives -= 1;
          combo = 0;
          showMessage(lives > 0 ? "철썩! 생명 -1" : "물풍선에 젖었다!");
          if (lives <= 0) finishGame();
        }
      }
    }

    if (!balloon.hit && balloon.entered && (balloon.y - balloon.radius > rect.height || balloon.y + balloon.radius < 0 || balloon.x - balloon.radius > rect.width || balloon.x + balloon.radius < 0)) {
      balloon.hit = true;
      if (!balloon.bonus && running) {
        combo += 1;
        score += 10 + Math.min(30, combo);
      }
    }
  });

  balloons = balloons.filter((balloon) => {
    if (balloon.hit) return false;
    const margin = balloon.radius + 90;
    return balloon.x > -margin && balloon.x < rect.width + margin && balloon.y > -margin && balloon.y < rect.height + margin;
  });

  mushrooms.forEach((mushroom) => {
    mushroom.spin += delta * 2;
    mushroom.x += mushroom.vx * delta + Math.sin(mushroom.spin) * 22 * delta;
    mushroom.y += mushroom.vy * delta + Math.cos(mushroom.spin) * 14 * delta;
    if (!mushroom.entered && mushroom.x > 0 && mushroom.x < rect.width && mushroom.y > 0 && mushroom.y < rect.height) {
      mushroom.entered = true;
    }

    if (!mushroom.eaten && nose) {
      const dx = mushroom.x - nose.x;
      const dy = mushroom.y - nose.y;
      if (Math.hypot(dx, dy) < mushroom.radius + nose.radius + 4) {
        mushroom.eaten = true;
        lives = Math.min(5, lives + 1);
        score += 30;
        makeSplash(mushroom.x, mushroom.y, "#fde68a", 18);
        showMessage("표고버섯 획득! 생명 +1");
      }
    }
  });

  mushrooms = mushrooms.filter((mushroom) => {
    if (mushroom.eaten) return false;
    const margin = mushroom.radius + 90;
    return mushroom.x > -margin && mushroom.x < rect.width + margin && mushroom.y > -margin && mushroom.y < rect.height + margin;
  });

  splashes.forEach((splash) => {
    splash.life -= delta;
    splash.x += splash.vx * delta;
    splash.y += splash.vy * delta;
    splash.vy += 260 * delta;
  });
  splashes = splashes.filter((splash) => splash.life > 0);

  if (score > bestScore) {
    bestScore = score;
    localStorage.setItem(BEST_KEY, String(bestScore));
  }

  updateHud();
}

function finishGame() {
  running = false;
  startButton.textContent = "다시 시작";
  quickStartButton.textContent = "다시 시작";
  showMessage(`게임 종료! 점수 ${score}`, 2600);
}

function drawBackground(width, height) {
  ctx.clearRect(0, 0, width, height);
  ctx.save();
  ctx.globalAlpha = 0.26;
  ctx.fillStyle = "#e0faff";
  for (let i = 0; i < 11; i += 1) {
    const x = ((performance.now() * 0.025 + i * 117) % (width + 90)) - 45;
    const y = 42 + ((i * 83) % Math.max(90, height - 140));
    ctx.beginPath();
    ctx.arc(x, y, 3 + (i % 3), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawBalloon(balloon) {
  ctx.save();
  ctx.translate(balloon.x, balloon.y);
  ctx.rotate(Math.sin(balloon.wobble) * 0.12);

  const gradient = ctx.createRadialGradient(-balloon.radius * 0.38, -balloon.radius * 0.42, 2, 0, 0, balloon.radius);
  gradient.addColorStop(0, "#ffffff");
  gradient.addColorStop(0.18, balloon.bonus ? "#cffafe" : "#e0f2fe");
  gradient.addColorStop(1, balloon.color);

  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.ellipse(0, 0, balloon.radius * 0.82, balloon.radius, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = balloon.bonus ? "#0891b2" : "#0369a1";
  ctx.beginPath();
  ctx.moveTo(-6, balloon.radius * 0.84);
  ctx.lineTo(6, balloon.radius * 0.84);
  ctx.lineTo(0, balloon.radius * 1.18);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

function drawMushroom(mushroom) {
  ctx.save();
  ctx.translate(mushroom.x, mushroom.y);
  ctx.rotate(Math.sin(mushroom.spin) * 0.14);
  ctx.shadowColor = "rgba(120, 53, 15, 0.3)";
  ctx.shadowBlur = 10;

  ctx.fillStyle = "#fff7ed";
  ctx.beginPath();
  ctx.roundRect(-9, 2, 18, 24, 8);
  ctx.fill();

  const capGradient = ctx.createRadialGradient(-8, -15, 2, 0, -8, 28);
  capGradient.addColorStop(0, "#fef3c7");
  capGradient.addColorStop(0.34, "#d97706");
  capGradient.addColorStop(1, "#78350f");
  ctx.fillStyle = capGradient;
  ctx.beginPath();
  ctx.arc(0, -4, 24, Math.PI, 0);
  ctx.quadraticCurveTo(18, 10, 0, 11);
  ctx.quadraticCurveTo(-18, 10, -24, -4);
  ctx.fill();

  ctx.fillStyle = "rgba(255, 247, 237, 0.9)";
  [[-9, -9, 4], [2, -16, 5], [12, -6, 3], [-2, -3, 3]].forEach(([x, y, r]) => {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  });

  ctx.restore();
}

function drawNoseCursor() {
  if (!nose) return;

  ctx.save();
  ctx.translate(nose.x, nose.y);
  ctx.shadowColor = "rgba(239, 68, 68, 0.75)";
  ctx.shadowBlur = 10;
  ctx.fillStyle = "#ef4444";
  ctx.beginPath();
  ctx.arc(0, 0, nose.radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = "#fee2e2";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, nose.radius + 3, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawSplash(splash) {
  const alpha = Math.max(0, splash.life / splash.maxLife);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = splash.color;
  ctx.beginPath();
  ctx.arc(splash.x, splash.y, splash.radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function draw() {
  const rect = canvas.getBoundingClientRect();
  drawBackground(rect.width, rect.height);
  balloons.forEach(drawBalloon);
  mushrooms.forEach(drawMushroom);
  splashes.forEach(drawSplash);
  drawNoseCursor();

  if (!running) {
    ctx.save();
    ctx.fillStyle = "rgba(8, 47, 73, 0.28)";
    ctx.fillRect(0, 0, rect.width, rect.height);
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.font = "900 26px system-ui";
    ctx.fillText("시작 버튼을 누르면 물풍선이 날아옵니다", rect.width / 2, rect.height / 2);
    ctx.restore();
  }
}

function tick(now) {
  resizeCanvas();
  updateNose();
  const delta = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;
  updateGame(delta, now);
  draw();
  requestAnimationFrame(tick);
}

async function boot() {
  try {
    resizeCanvas();
    loadingText.textContent = "카메라 권한을 기다리는 중...";
    await setupCamera();
    loadingText.textContent = "코끝 추적 엔진을 불러오는 중...";
    await setupFaceLandmarker();
    loadingLayer.classList.add("hidden");
    setBadge("준비 완료", "bg-cyan-100 text-cyan-800");
    showMessage("코끝으로 물풍선을 피해보세요");
    requestAnimationFrame(tick);
  } catch (error) {
    useFallbackTracking = true;
    cameraReady = true;
    loadingLayer.classList.add("hidden");
    setBadge("테스트 모드", "bg-sky-100 text-sky-800");
    showMessage("카메라 권한이 막혀 마우스 테스트 모드로 전환했습니다", 2600);
    requestAnimationFrame(tick);
  }
}

function startGame() {
  if (!useFallbackTracking && (!cameraReady || !faceLandmarker)) return;
  resetGameState();
  if (useFallbackTracking && !nose) {
    const rect = canvas.getBoundingClientRect();
    nose = { x: rect.width / 2, y: rect.height * 0.72, radius: 9 };
  }
  running = true;
  gameStartedAt = performance.now();
  lastSpawn = performance.now();
  startButton.textContent = "재시작";
  quickStartButton.textContent = "재시작";
  showMessage("장흥 물축제 시작!");
}

startButton.addEventListener("click", startGame);
quickStartButton.addEventListener("click", startGame);

resetButton.addEventListener("click", () => {
  running = false;
  resetGameState();
  startButton.textContent = "시작";
  quickStartButton.textContent = "바로 시작";
  showMessage("깨끗하게 초기화!");
});

difficultySelect.addEventListener("change", () => {
  showMessage(`난이도: ${difficultySelect.selectedOptions[0].textContent}`);
});

window.addEventListener("resize", resizeCanvas);
canvas.addEventListener("mousemove", setFallbackNose);
canvas.addEventListener("touchmove", (event) => {
  event.preventDefault();
  setFallbackNose(event);
}, { passive: false });
boot();
