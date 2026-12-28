const GLYPHS: Record<string, string[]> = {
  S: ["01111", "11000", "11000", "01110", "00011", "00011", "11110"],
  M: ["110011", "111111", "111111", "110011", "110011", "110011", "110011"],
  E: ["11111", "11000", "11000", "11110", "11000", "11000", "11111"],
  L: ["11000", "11000", "11000", "11000", "11000", "11000", "11111"],
  T: ["111111", "001100", "001100", "001100", "001100", "001100", "001100"],
  R: ["11110", "11011", "11011", "11110", "11011", "11011", "11011"],
  I: ["1111", "0110", "0110", "0110", "0110", "0110", "1111"],
  A: ["01110", "11011", "11011", "11111", "11011", "11011", "11011"],
};

/** 2倍解像度 ①×②ハイブリッドドット絵ロゴ（SMELTERIA）を描画 */
export function renderHybridLogo(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext("2d")!;
  const word = "SMELTERIA";
  const sub = 2;
  const scale = 4;
  const letterGap = 3;
  const padX = 5;
  const padY = 5;

  let totalW = padX * 2;
  for (let i = 0; i < word.length; i++) {
    totalW += GLYPHS[word[i]][0].length * sub + (i < word.length - 1 ? letterGap : 0);
  }
  const totalH = 7 * sub + padY * 2 + 3;

  canvas.width = totalW * scale;
  canvas.height = totalH * scale;
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const grid = Array.from({ length: totalH }, () => Array<number>(totalW).fill(0));
  let curX = padX;
  for (const ch of word) {
    const g = GLYPHS[ch];
    for (let r = 0; r < g.length; r++) {
      for (let c = 0; c < g[r].length; c++) {
        if (g[r][c] === "1") {
          for (let sy = 0; sy < sub; sy++) {
            for (let sx = 0; sx < sub; sx++) {
              grid[padY + r * sub + sy][curX + c * sub + sx] = 1;
            }
          }
        }
      }
    }
    curX += g[0].length * sub + letterGap;
  }

  const dpx = (x: number, y: number, col: string) => {
    if (x < 0 || x >= totalW || y < 0 || y >= totalH) return;
    ctx.fillStyle = col;
    ctx.fillRect(x * scale, y * scale, scale, scale);
  };

  for (let y = 0; y < totalH; y++) {
    for (let x = 0; x < totalW; x++) {
      if (!grid[y][x]) continue;
      dpx(x, y + 2, "#0d0f14");
      dpx(x, y + 1, "#181d26");
    }
  }

  for (let y = 1; y < totalH - 1; y++) {
    for (let x = 1; x < totalW - 1; x++) {
      if (grid[y][x]) continue;
      const adj =
        grid[y - 1][x] || grid[y + 1][x] || grid[y][x - 1] || grid[y][x + 1] ||
        grid[y - 1][x - 1] || grid[y - 1][x + 1] || grid[y + 1][x - 1] || grid[y + 1][x + 1];
      if (adj) dpx(x, y, "#12151c");
    }
  }

  const glyphH = 7 * sub;
  for (let y = 0; y < totalH; y++) {
    for (let x = 0; x < totalW; x++) {
      if (!grid[y][x]) continue;
      const t = (y - padY) / Math.max(1, glyphH - 1);
      const isTop = !grid[y - 1]?.[x];
      const isLeft = !grid[y]?.[x - 1];
      const isBot = !grid[y + 1]?.[x];
      const isRight = !grid[y]?.[x + 1];

      let col = t < 0.25 ? "#cfd7e3" : t < 0.5 ? "#9ea9b8" : t < 0.72 ? "#778291" : t < 0.86 ? "#8f694e" : "#b56a3b";
      const noise = (x * 19 + y * 37) % 11;
      if (noise === 0 && t < 0.72) col = "#8690a0";
      if (noise === 1 && t < 0.72) col = "#b2bccb";

      if (isTop) col = "#f2f7ff";
      else if (isLeft && t < 0.78) col = "#dce5f2";
      else if (isBot) col = "#4a2c1c";
      else if (isRight) col = "#464e5a";

      dpx(x, y, col);
    }
  }

  const ores = ["#B85D3B", "#58B368", "#F7C948", "#74C0FC"];
  for (let y = padY + 1; y < padY + glyphH - 1; y++) {
    for (let x = padX + 1; x < totalW - padX - 1; x++) {
      if (!grid[y][x] || !grid[y - 1][x] || !grid[y + 1][x] || !grid[y][x - 1] || !grid[y][x + 1]) continue;
      if ((x * 53 + y * 97) % 41 === 0) dpx(x, y, ores[(x + y) % ores.length]);
    }
  }
}

export type TitleTimeMode = "day" | "dusk" | "night";

/** 地上（木・廃坑入口）＋地下断面（鉱脈・発光鉱石）のライブ背景アニメーション */
export function startTitleBackground(canvas: HTMLCanvasElement, getTimeMode: () => TitleTimeMode): () => void {
  const ctx = canvas.getContext("2d")!;
  let lw = 320;
  const lh = 180;
  let tick = 0;
  let rafId = 0;

  const clouds = [
    { x: 25, y: 22, w: 38, h: 10, spd: 0.04 },
    { x: 135, y: 14, w: 48, h: 12, spd: 0.03 },
    { x: 240, y: 28, w: 32, h: 9, spd: 0.05 },
  ];

  const resize = () => {
    const ratio = window.innerWidth / Math.max(1, window.innerHeight);
    lw = Math.max(240, Math.round(lh * ratio));
    canvas.width = lw;
    canvas.height = lh;
    ctx.imageSmoothingEnabled = false;
  };
  resize();
  window.addEventListener("resize", resize);

  const px = (x: number, y: number, w: number, h: number, col: string) => {
    ctx.fillStyle = col;
    ctx.fillRect(Math.floor(x), Math.floor(y), Math.floor(w), Math.floor(h));
  };

  const draw = () => {
    tick++;
    const timeMode = getTimeMode();
    const groundY = 112;
    const skyColors = {
      day: ["#4b90c9", "#8ecae6", "#d8f0fa"],
      dusk: ["#241c3d", "#803b59", "#e08453"],
      night: ["#080c17", "#121b30", "#1c2b47"],
    }[timeMode];

    const grad = ctx.createLinearGradient(0, 0, 0, groundY);
    grad.addColorStop(0, skyColors[0]);
    grad.addColorStop(0.65, skyColors[1]);
    grad.addColorStop(1, skyColors[2]);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, lw, groundY);

    if (timeMode === "night") {
      for (let i = 0; i < 36; i++) {
        const sx = (i * 53 + 11) % lw;
        const sy = (i * 29 + 7) % (groundY - 30);
        ctx.fillStyle = `rgba(255,255,240,${Math.sin(tick * 0.05 + i) > 0.2 ? 0.9 : 0.35})`;
        ctx.fillRect(sx, sy, 1, 1);
      }
    }

    const cloudCol = timeMode === "night" ? "rgba(160,180,210,0.14)" : timeMode === "dusk" ? "rgba(255,195,155,0.45)" : "rgba(255,255,255,0.75)";
    for (const c of clouds) {
      c.x += c.spd;
      if (c.x > lw + 20) c.x = -c.w - 10;
      px(c.x, c.y, c.w, c.h, cloudCol);
      px(c.x + 6, c.y - 4, c.w - 12, 5, cloudCol);
    }

    const mtCol1 = timeMode === "night" ? "#162033" : timeMode === "dusk" ? "#4b2c44" : "#5e87a1";
    const mtCol2 = timeMode === "night" ? "#1c2838" : timeMode === "dusk" ? "#3b2838" : "#49736b";
    for (let x = 0; x < lw; x += 2) {
      const h1 = Math.floor(24 + Math.sin(x * 0.025) * 14 + Math.cos(x * 0.06) * 6);
      px(x, groundY - h1, 2, h1, mtCol1);
      const h2 = Math.floor(14 + Math.sin(x * 0.04 + 1.5) * 9);
      px(x, groundY - h2, 2, h2, mtCol2);
    }

    // カシ・ヒッコリー・廃坑入口・イチイ
    const oakX = Math.round(lw * 0.14);
    px(oakX - 3, groundY - 22, 6, 22, "#4A2E1B");
    px(oakX - 12, groundY - 36, 24, 16, "#2F6B3B");
    px(oakX + 2, groundY - 35, 10, 14, "#1F4D29");

    const hickX = Math.round(lw * 0.28);
    px(hickX - 2, groundY - 28, 4, 28, "#7A6A58");
    px(hickX - 7, groundY - 48, 14, 26, "#A3C93A");
    px(hickX - 5, groundY - 52, 10, 5, "#E0B838");

    const mineX = Math.round(lw * 0.5);
    px(mineX - 14, groundY - 20, 28, 20, "#12141a");
    px(mineX - 15, groundY - 22, 30, 3, "#5C3A21");
    px(mineX - 14, groundY - 19, 3, 19, "#4A2E1B");
    px(mineX + 11, groundY - 19, 3, 19, "#3B2314");
    px(mineX - 1, groundY - 17, 2, 3, "#FFF3B0");

    const yewX = Math.round(lw * 0.76);
    px(yewX - 2, groundY - 12, 4, 12, "#7A3828");
    for (let i = 0; i < 24; i++) {
      const hw = Math.floor((i / 24) * 10) + 1;
      px(yewX - hw, groundY - 34 + i, hw * 2, 1, "#1E462E");
    }
    px(yewX - 3, groundY - 22, 1, 1, "#E03131");
    px(yewX + 2, groundY - 17, 1, 1, "#E03131");

    // 地下断面
    px(0, groundY, lw, 4, timeMode === "night" ? "#1f472a" : "#4a8a43");
    px(0, groundY + 4, lw, 12, "#5c3d28");
    px(0, groundY + 16, lw, lh - groundY - 16, "#2c303a");

    // 鉱脈（自然銅・孔雀石・灯晶石・冷鉱）
    px(Math.round(lw * 0.14), groundY + 22, 5, 4, "#B85D3B");
    px(Math.round(lw * 0.34), groundY + 28, 6, 3, "#1F6E43");
    px(Math.round(lw * 0.22), groundY + 44, 4, 3, "#FFF3B0");
    px(Math.round(lw * 0.78), groundY + 38, 4, 3, "#74C0FC");

    rafId = requestAnimationFrame(draw);
  };
  rafId = requestAnimationFrame(draw);

  return () => {
    cancelAnimationFrame(rafId);
    window.removeEventListener("resize", resize);
  };
}
