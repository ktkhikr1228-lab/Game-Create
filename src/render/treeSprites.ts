import type { TreeId } from "../data/trees";

export const TREE_W = 64;
export const TREE_H = 128;
const TREE_SCALE = 2;

export const TREE_SPRITE_W = TREE_W * TREE_SCALE; // 128
export const TREE_SPRITE_H = TREE_H * TREE_SCALE; // 256

interface TreeArtPalette {
  trunkOut: string;
  trunk: [string, string, string]; // [dark, mid, light]
  leafOut: string;
  leaf: [string, string, string]; // [dark, mid, light]
  accent?: [string, string]; // [main, highlight]
}

/**
 * prototype/alpha-ore-tree-catalog.html 準拠の7樹種3階調パレット＋輪郭色
 */
const TREE_PALETTES: Record<TreeId, TreeArtPalette> = {
  oak: {
    trunkOut: "#21130a",
    trunk: ["#3b2515", "#573820", "#704b2d"],
    leafOut: "#122e14",
    leaf: ["#1f4d22", "#327335", "#4f994a"],
  },
  hickory: {
    trunkOut: "#2b2622",
    trunk: ["#4f4842", "#70675e", "#8f857a"],
    leafOut: "#314711",
    leaf: ["#597d22", "#8cb02c", "#d4c944"],
  },
  ash: {
    trunkOut: "#332e29",
    trunk: ["#5c544b", "#7d7367", "#9e9487"],
    leafOut: "#1d401b",
    leaf: ["#366e32", "#57a34b", "#88d16b"],
  },
  teak: {
    trunkOut: "#291109",
    trunk: ["#4d2214", "#733520", "#94482c"],
    leafOut: "#0b2921",
    leaf: ["#16473a", "#246e5a", "#3c997d"],
  },
  lignum_vitae: {
    trunkOut: "#0d0806",
    trunk: ["#1c1410", "#30231b", "#4a3b2a"],
    leafOut: "#0a1c10",
    leaf: ["#173821", "#255733", "#367847"],
    accent: ["#5ca8ff", "#a8d8ff"],
  },
  bamboo: {
    trunkOut: "#162e14",
    trunk: ["#2a5c28", "#4e9942", "#82cc66"],
    leafOut: "#1e4219",
    leaf: ["#3b8032", "#63b54e", "#99e079"],
  },
  yew: {
    trunkOut: "#2e130c",
    trunk: ["#542619", "#7d3a26", "#a35237"],
    leafOut: "#0c2113",
    leaf: ["#163b22", "#245c34", "#387d49"],
    accent: ["#e63946", "#ff8a93"],
  },
};

type PixelKind = 0 | 1 | 2 | 3; // 0=empty, 1=trunk, 2=leaf, 3=accent

interface PixelBuffer {
  colors: (string | null)[];
  kinds: Uint8Array;
}

function createBuffer(): PixelBuffer {
  return {
    colors: new Array<string | null>(TREE_W * TREE_H).fill(null),
    kinds: new Uint8Array(TREE_W * TREE_H),
  };
}

function hash2d(x: number, y: number, seed: number): number {
  let n = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

interface VariantParams {
  flip: boolean;
  heightShift: number;
  lean: number;
  crownShiftX: number;
  seed: number;
}

function getVariantParams(v: number): VariantParams {
  switch (v) {
    case 1:
      return { flip: true, heightShift: -4, lean: 2, crownShiftX: -2, seed: 101 };
    case 2:
      return { flip: false, heightShift: 4, lean: -2, crownShiftX: 2, seed: 211 };
    case 3:
      return { flip: true, heightShift: 2, lean: 1, crownShiftX: 1, seed: 307 };
    default:
      return { flip: false, heightShift: 0, lean: 0, crownShiftX: 0, seed: 47 };
  }
}

function renderTreeBuffer(treeId: TreeId, variant: number): PixelBuffer {
  const pal = TREE_PALETTES[treeId];
  const vp = getVariantParams(variant);
  const buf = createBuffer();
  const cx = 32;
  const groundY = TREE_H - 1;

  const mapX = (x: number): number => {
    const ix = Math.round(x);
    return vp.flip ? TREE_W - 1 - ix : ix;
  };

  const setRaw = (x: number, y: number, col: string, kind: PixelKind): void => {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || ix >= TREE_W || iy < 0 || iy >= TREE_H) return;
    const i = iy * TREE_W + ix;
    buf.colors[i] = col;
    buf.kinds[i] = kind;
  };

  const setMapped = (x: number, y: number, col: string, kind: PixelKind): void => {
    setRaw(mapX(x), y, col, kind);
  };

  // 左上からの統一ライティングで3階調の葉塊を描く（反転後も光方向を一貫させる）
  const fillLeafBlob = (
    rawCx: number,
    cy: number,
    rx: number,
    ry: number,
    opts: { sparse?: boolean; jitter?: number; highlightBias?: number } = {},
  ): void => {
    const { sparse = false, jitter = 0.16, highlightBias = 0 } = opts;
    const mcx = mapX(rawCx);
    const [l0, l1, l2] = pal.leaf;
    for (let y = Math.floor(cy - ry - 1); y <= Math.ceil(cy + ry + 1); y++) {
      for (let x = Math.floor(mcx - rx - 1); x <= Math.ceil(mcx + rx + 1); x++) {
        if (x < 1 || x >= TREE_W - 1 || y < 1 || y >= TREE_H - 1) continue;
        const dx = (x - mcx) / rx;
        const dy = (y - cy) / ry;
        const n = hash2d(x, y, vp.seed + 13);
        const d = dx * dx + dy * dy + (n - 0.5) * jitter;
        if (d > 1.0) continue;
        if (sparse && d > 0.24 && ((x * 5 + y * 11 + vp.seed) & 3) === 0) continue;

        // 左上が明るく、右下が影
        const shade = dx * 0.54 + dy * 0.72 + (n - 0.5) * 0.28 - highlightBias;
        let col = l1;
        if (shade > 0.34) col = l0;
        else if (shade < -0.25) col = l2;
        setRaw(x, y, col, 2);
      }
    }
  };

  const drawTrunkSpan = (
    rawCenterX: number,
    y: number,
    halfW: number,
    barkStyle: "fissure" | "peel" | "smooth" | "gnarled",
  ): void => {
    const mcx = mapX(rawCenterX);
    const [t0, t1, t2] = pal.trunk;
    for (let dx = -halfW; dx <= halfW; dx++) {
      const x = mcx + dx;
      let col = t1;
      if (dx >= halfW - 1 && halfW >= 2) col = t0;
      else if (dx === -halfW + (halfW >= 3 ? 1 : 0)) col = t2;
      else if (dx === -halfW + 2 && halfW >= 5) col = t2;
      else if (dx === -halfW && halfW >= 3) col = t1;

      if (barkStyle === "fissure") {
        if (
          (dx === 0 && (y + vp.seed) % 5 <= 1) ||
          (dx === -1 && (y + vp.seed) % 7 === 2) ||
          (halfW >= 4 && dx === 2 && (y + vp.seed) % 6 === 3)
        ) {
          col = t0;
        } else if (halfW >= 4 && dx === -2 && (y + vp.seed) % 6 === 1) {
          col = t2;
        }
      } else if (barkStyle === "peel") {
        if ((y + vp.seed) % 6 === 0 && (dx === -halfW || dx === 0)) col = t2;
        if ((y + vp.seed) % 7 === 3 && (dx === 1 || dx === -1)) col = t0;
      } else if (barkStyle === "gnarled") {
        if ((x + y * 2) % 5 === 0) col = t0;
        else if (dx === -halfW + 1 && y % 3 === 0) col = t2;
        else if (halfW >= 3 && (x * 2 + y) % 7 === 0) col = t0;
      }
      setRaw(x, y, col, 1);
    }
  };

  const drawBranch = (x0: number, y0: number, x1: number, y1: number, thick = 1): void => {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const bx = x0 + (x1 - x0) * t;
      const by = y0 + (y1 - y0) * t;
      setMapped(bx, by, pal.trunk[1], 1);
      if (thick >= 2) {
        setMapped(bx, by + 1, pal.trunk[0], 1);
      }
      if (thick >= 3) {
        setMapped(bx, by - 1, pal.trunk[2], 1);
      }
    }
  };

  const drawAccentDot = (rawX: number, y: number, size: 1 | 2 = 2): void => {
    if (!pal.accent) return;
    const mx = mapX(rawX);
    setRaw(mx, y, pal.accent[0], 3);
    if (size === 2) {
      setRaw(mx + 1, y, pal.accent[0], 3);
      setRaw(mx, y - 1, pal.accent[1], 3);
    }
  };

  const hs = vp.heightShift;
  const cs = vp.crownShiftX;

  switch (treeId) {
    case "oak": {
      // カシ：どっしり太い長幹＋根張り＋縦割れ樹皮＋丸く厚みのある壮大な大樹冠
      const trunkTop = 52 + hs;
      for (let y = trunkTop; y <= groundY; y++) {
        const progress = (y - trunkTop) / Math.max(1, groundY - trunkTop);
        const leanOff = Math.round((1 - progress) * vp.lean * 1.4);
        const halfW =
          y >= groundY - 4 ? 6 : y >= groundY - 9 ? 5 : y >= groundY - 22 ? 4 : 3;
        drawTrunkSpan(cx + leanOff, y, halfW, "fissure");
      }
      // 根の張り出しディテール
      setMapped(cx - 7, groundY, pal.trunk[0], 1);
      setMapped(cx - 7, groundY - 1, pal.trunk[1], 1);
      setMapped(cx - 8, groundY, pal.trunk[0], 1);
      setMapped(cx + 7, groundY, pal.trunk[0], 1);
      setMapped(cx + 7, groundY - 1, pal.trunk[0], 1);
      setMapped(cx + 8, groundY, pal.trunk[0], 1);

      // 幹の途中から伸びる小節と太い左右・上方の枝
      const topLean = Math.round(vp.lean * 1.4);
      drawBranch(cx + topLean - 2, 66 + hs, cx - 16, 48 + hs, 3);
      drawBranch(cx + topLean + 2, 62 + hs, cx + 16, 45 + hs, 3);
      drawBranch(cx + topLean - 1, 56 + hs, cx - 10, 36 + hs, 2);
      drawBranch(cx + topLean + 1, 54 + hs, cx + 11, 34 + hs, 2);
      drawBranch(cx - 9, 55 + hs, cx - 18, 43 + hs, 1);
      drawBranch(cx + 9, 52 + hs, cx + 18, 40 + hs, 1);

      // 重厚な丸い大樹冠（奥の影塊 → 左右の大枝葉塊 → 上層葉塊 → 頂点の明るい塊）
      fillLeafBlob(cx + cs, 44 + hs, 21, 14, { jitter: 0.22 });
      fillLeafBlob(cx - 14 + cs, 43 + hs, 11.5, 10, { jitter: 0.18 });
      fillLeafBlob(cx + 14 + cs, 45 + hs, 11.5, 10, { jitter: 0.18 });
      fillLeafBlob(cx - 9 + cs, 29 + hs, 12.5, 10.5, { jitter: 0.18, highlightBias: 0.08 });
      fillLeafBlob(cx + 10 + cs, 31 + hs, 12, 10, { jitter: 0.18, highlightBias: 0.04 });
      fillLeafBlob(cx - 2 + cs, 18 + hs, 13.5, 10, { jitter: 0.16, highlightBias: 0.18 });
      fillLeafBlob(cx + 7 + cs, 21 + hs, 10, 8.5, { jitter: 0.16, highlightBias: 0.08 });
      break;
    }

    case "hickory": {
      // ヒッコリー：スラッと高い長幹＋灰茶の剥がれ樹皮＋縦長楕円の黄緑〜黄金葉
      const trunkTop = 34 + hs;
      for (let y = trunkTop; y <= groundY; y++) {
        const halfW = y >= groundY - 5 ? 4 : y >= groundY - 14 ? 3 : 2;
        drawTrunkSpan(cx, y, halfW, "peel");
        // めくれて反り返る樹皮の突起（長い幹全体にわたって配置）
        if (y > 64 + hs && y < groundY - 4 && (y + vp.seed) % 7 === 0) {
          setMapped(cx - halfW - 1, y, pal.trunk[2], 1);
          setMapped(cx - halfW - 1, y + 1, pal.trunk[0], 1);
          setMapped(cx - halfW - 1, y + 2, pal.trunk[0], 1);
        }
        if (y > 68 + hs && y < groundY - 3 && (y + vp.seed) % 8 === 3) {
          setMapped(cx + halfW + 1, y, pal.trunk[0], 1);
          setMapped(cx + halfW + 1, y + 1, pal.trunk[1], 1);
        }
      }
      // 根張り
      setMapped(cx - 5, groundY, pal.trunk[0], 1);
      setMapped(cx + 5, groundY, pal.trunk[0], 1);

      // 上向きに伸びる枝
      drawBranch(cx - 2, 66 + hs, cx - 10, 52 + hs, 2);
      drawBranch(cx + 2, 60 + hs, cx + 10, 46 + hs, 2);
      drawBranch(cx - 1, 48 + hs, cx - 9, 36 + hs, 1);
      drawBranch(cx + 1, 44 + hs, cx + 9, 33 + hs, 1);

      // 縦長の楕円大樹冠（黄金葉が上部に輝く）
      fillLeafBlob(cx + cs, 41 + hs, 13.5, 26, { jitter: 0.18 });
      fillLeafBlob(cx - 8 + cs, 48 + hs, 8.5, 12, { jitter: 0.16 });
      fillLeafBlob(cx + 8 + cs, 51 + hs, 8.5, 11.5, { jitter: 0.16 });
      fillLeafBlob(cx - 7 + cs, 31 + hs, 8.5, 11, { jitter: 0.15, highlightBias: 0.1 });
      fillLeafBlob(cx + 7 + cs, 34 + hs, 8, 10.5, { jitter: 0.15, highlightBias: 0.06 });
      fillLeafBlob(cx - 1 + cs, 17 + hs, 10.5, 11.5, { jitter: 0.14, highlightBias: 0.28 });
      fillLeafBlob(cx + 4 + cs, 24 + hs, 8, 9, { jitter: 0.14, highlightBias: 0.16 });
      break;
    }

    case "ash": {
      // トネリコ：細身でしなやかな灰色の長幹＋Y字に伸びる細枝＋透け感のある若草葉
      const trunkTop = 56 + hs;
      for (let y = trunkTop; y <= groundY; y++) {
        const progress = (y - trunkTop) / Math.max(1, groundY - trunkTop);
        const sway = Math.round(Math.sin(progress * Math.PI) * (vp.lean || 1.6));
        const halfW = y >= groundY - 5 ? 3 : y >= groundY - 46 ? 2 : 1;
        drawTrunkSpan(cx + sway, y, halfW, "smooth");
      }
      setMapped(cx - 4, groundY, pal.trunk[0], 1);
      setMapped(cx + 4, groundY, pal.trunk[0], 1);

      // Y字に高く広がる細枝と副枝
      drawBranch(cx, 64 + hs, cx - 14, 38 + hs, 2);
      drawBranch(cx, 62 + hs, cx + 15, 36 + hs, 2);
      drawBranch(cx, 58 + hs, cx - 1 + cs, 20 + hs, 1);
      drawBranch(cx - 7, 50 + hs, cx - 19, 41 + hs, 1);
      drawBranch(cx + 8, 48 + hs, cx + 19, 39 + hs, 1);
      drawBranch(cx - 10, 44 + hs, cx - 13, 26 + hs, 1);
      drawBranch(cx + 10, 43 + hs, cx + 14, 25 + hs, 1);
      drawBranch(cx - 1, 36 + hs, cx + 6 + cs, 23 + hs, 1);

      // 透け感のある若草葉クラスター（隙間から枝と空が見える）
      fillLeafBlob(cx - 17 + cs, 41 + hs, 9, 7.5, { sparse: true, jitter: 0.24 });
      fillLeafBlob(cx + 17 + cs, 39 + hs, 9, 7.5, { sparse: true, jitter: 0.24 });
      fillLeafBlob(cx - 12 + cs, 28 + hs, 9.5, 8, { sparse: true, jitter: 0.24, highlightBias: 0.1 });
      fillLeafBlob(cx + 13 + cs, 27 + hs, 9.5, 8, { sparse: true, jitter: 0.24, highlightBias: 0.05 });
      fillLeafBlob(cx + cs, 19 + hs, 12.5, 9, { sparse: true, jitter: 0.22, highlightBias: 0.16 });
      fillLeafBlob(cx - 6 + cs, 46 + hs, 7.5, 6, { sparse: true, jitter: 0.22 });
      fillLeafBlob(cx + 7 + cs, 44 + hs, 7.5, 6, { sparse: true, jitter: 0.22 });
      break;
    }

    case "teak": {
      // チーク：油分を感じる赤茶の太長幹＋重なり合う深い青緑の大葉（4段層）
      const trunkTop = 44 + hs;
      for (let y = trunkTop; y <= groundY; y++) {
        const halfW =
          y >= groundY - 6 ? 5 : y >= groundY - 15 ? 4 : y >= groundY - 40 ? 3 : 2;
        drawTrunkSpan(cx, y, halfW, "fissure");
      }
      setMapped(cx - 6, groundY, pal.trunk[0], 1);
      setMapped(cx - 6, groundY - 1, pal.trunk[1], 1);
      setMapped(cx + 6, groundY, pal.trunk[0], 1);

      // 水平気味に大きく張る2段の太枝
      drawBranch(cx - 2, 68 + hs, cx - 18, 60 + hs, 3);
      drawBranch(cx + 2, 66 + hs, cx + 18, 58 + hs, 3);
      drawBranch(cx - 2, 50 + hs, cx - 14, 42 + hs, 2);
      drawBranch(cx + 2, 48 + hs, cx + 14, 40 + hs, 2);

      // 大きな葉が重なる4段の大樹冠
      fillLeafBlob(cx - 12 + cs, 60 + hs, 13.5, 7.5, { jitter: 0.14 });
      fillLeafBlob(cx + 12 + cs, 60 + hs, 13.5, 7.5, { jitter: 0.14 });
      fillLeafBlob(cx + cs, 58 + hs, 15.5, 6.5, { jitter: 0.14 });

      fillLeafBlob(cx - 9 + cs, 45 + hs, 13.5, 7.2, { jitter: 0.14, highlightBias: 0.03 });
      fillLeafBlob(cx + 9 + cs, 45 + hs, 13.5, 7.2, { jitter: 0.14, highlightBias: 0.02 });
      fillLeafBlob(cx + cs, 43 + hs, 17.5, 7.5, { jitter: 0.14, highlightBias: 0.06 });

      fillLeafBlob(cx + cs, 30 + hs, 16.5, 7.2, { jitter: 0.12, highlightBias: 0.12 });
      fillLeafBlob(cx - 1 + cs, 18 + hs, 12.5, 6.5, { jitter: 0.12, highlightBias: 0.18 });

      // 重なる大葉の垂れ下がりエッジ（チーク特有の大きな葉先）
      for (let x = cx - 22 + cs; x <= cx + 22 + cs; x += 4) {
        setMapped(x, 67 + hs, pal.leaf[0], 2);
        setMapped(x + 1, 67 + hs, pal.leaf[1], 2);
        setMapped(x, 68 + hs, pal.leaf[0], 2);
        if (Math.abs(x - cx) < 18) {
          setMapped(x + 1, 52 + hs, pal.leaf[0], 2);
          setMapped(x + 2, 52 + hs, pal.leaf[1], 2);
        }
        if (Math.abs(x - cx) < 14) {
          setMapped(x, 37 + hs, pal.leaf[0], 2);
        }
      }
      break;
    }

    case "lignum_vitae": {
      // リグナムバイタ：節くれだった曲がり黒茶幹（根元ズレ無し baseSin 補正）＋密な暗緑葉＋青い小花ドット
      const bendAmp = variant === 2 ? 5.6 : 4.5;
      const baseSin = Math.sin(variant * 0.5);
      const trunkH = 50 - hs;
      const bendAt = (i: number): number =>
        Math.round((Math.sin(i * 0.14 + variant * 0.5) - baseSin) * bendAmp);

      for (let i = 0; i <= trunkH; i++) {
        const y = groundY - i;
        const bend = bendAt(i);
        const halfW = i < 6 ? 4 : i < 16 ? 3 : 2;
        drawTrunkSpan(cx + bend, y, halfW, "gnarled");
        // 節こぶ
        if (i === 14 || i === 26 || i === 38) {
          setMapped(cx + bend - halfW - 1, y, pal.trunk[0], 1);
          setMapped(cx + bend - halfW - 1, y - 1, pal.trunk[2], 1);
          setMapped(cx + bend + halfW + 1, y - 2, pal.trunk[0], 1);
        }
      }
      // 根張り（i=0 で bend===0 なので cx にぴたり接地）
      setMapped(cx - 5, groundY, pal.trunk[0], 1);
      setMapped(cx - 5, groundY - 1, pal.trunk[1], 1);
      setMapped(cx + 5, groundY, pal.trunk[0], 1);

      const bMid = bendAt(Math.round(trunkH * 0.72));
      const bTop = bendAt(trunkH);
      const branchY = groundY - Math.round(trunkH * 0.76);
      drawBranch(cx + bMid - 1, branchY, cx + bTop - 16, branchY - 12, 3);
      drawBranch(cx + bMid + 2, branchY - 2, cx + bTop + 16, branchY - 11, 3);
      drawBranch(cx + bTop - 1, groundY - trunkH + 4, cx + bTop - 10, groundY - trunkH - 12, 2);
      drawBranch(cx + bTop + 1, groundY - trunkH + 4, cx + bTop + 11, groundY - trunkH - 11, 2);

      // 密で重厚な暗緑の葉冠
      const crownX = cx + Math.round(bTop * 0.5) + cs;
      const crownY = groundY - trunkH - 11;
      fillLeafBlob(crownX, crownY, 20, 12.5, { jitter: 0.18 });
      fillLeafBlob(crownX - 13, crownY + 4, 10, 8.5, { jitter: 0.14 });
      fillLeafBlob(crownX + 13, crownY + 3, 10, 8.5, { jitter: 0.14 });
      fillLeafBlob(crownX - 4, crownY - 8, 12.5, 7.5, { jitter: 0.12, highlightBias: 0.12 });
      fillLeafBlob(crownX + 7, crownY - 6, 10, 6.8, { jitter: 0.12, highlightBias: 0.06 });

      // 青い小花ドット（リグナムバイタの象徴）
      const flowers: readonly [number, number][] = [
        [crownX - 14, crownY + 2],
        [crownX - 9, crownY - 5],
        [crownX - 2, crownY - 10],
        [crownX + 6, crownY - 7],
        [crownX + 14, crownY + 1],
        [crownX - 6, crownY + 2],
        [crownX + 2, crownY - 1],
        [crownX + 10, crownY + 5],
        [crownX - 16, crownY + 7],
        [crownX - 3, crownY + 8],
        [crownX + 5, crownY + 8],
        [crownX + 16, crownY + 6],
      ];
      for (let i = 0; i < flowers.length; i++) {
        const [fx, fy] = flowers[i];
        drawAccentDot(fx, fy, i % 2 === 0 ? 2 : 1);
      }
      break;
    }

    case "bamboo": {
      // 竹：複数本の細い緑の直立長茎＋黒い横節＋サラサラした笹の葉（横幅制御済み）
      const culms =
        variant === 2
          ? [
              { x: cx - 9, top: 24, w: 3 },
              { x: cx - 2, top: 10, w: 3 },
              { x: cx + 4, top: 18, w: 3 },
              { x: cx + 10, top: 36, w: 2 },
            ]
          : variant === 3
            ? [
                { x: cx - 10, top: 30 + hs, w: 2 },
                { x: cx - 4, top: 14 + hs, w: 3 },
                { x: cx + 3, top: 10 + hs, w: 3 },
                { x: cx + 9, top: 26 + hs, w: 3 },
              ]
            : [
                { x: cx - 9, top: 22 + hs, w: 3 },
                { x: cx, top: 10 + hs, w: 3 },
                { x: cx + 8, top: 28 + hs, w: 3 },
              ];

      for (const culm of culms) {
        const mx = mapX(culm.x);
        const topY = Math.max(6, culm.top);
        for (let y = topY; y <= groundY; y++) {
          const distFromGround = groundY - y;
          const isNode = distFromGround % 10 === 0 && y < groundY - 2;
          const isAboveNode = distFromGround % 10 === 1 && y < groundY - 2;
          if (isNode) {
            for (let dx = 0; dx < culm.w; dx++) setRaw(mx + dx, y, pal.trunkOut, 1);
          } else if (isAboveNode) {
            for (let dx = 0; dx < culm.w; dx++) setRaw(mx + dx, y, pal.trunk[2], 1);
          } else {
            setRaw(mx, y, pal.trunk[2], 1);
            if (culm.w >= 2) setRaw(mx + 1, y, pal.trunk[1], 1);
            if (culm.w >= 3) setRaw(mx + 2, y, pal.trunk[0], 1);
          }
        }
        // 上部の笹の葉（左右へサラッと垂れる・複数段）
        const leafLevels = [topY, topY + 10, topY + 20, topY + 30];
        leafLevels.forEach((ly, li) => {
          if (ly > groundY - 28) return;
          const span = li === 0 ? 10 : li === 1 ? 9 : li === 2 ? 7 : 6;
          for (let dx = -span; dx <= span; dx++) {
            if (dx === 0) continue;
            const adx = Math.abs(dx);
            const drop = Math.floor(adx * 0.45);
            const col = adx <= 3 ? pal.leaf[2] : adx <= span - 2 ? pal.leaf[1] : pal.leaf[0];
            const lx = mx + 1 + dx;
            if (lx < 1 || lx >= TREE_W - 1) continue;
            setRaw(lx, ly + drop, col, 2);
            if (adx <= span - 2) {
              setRaw(lx, ly + drop - 1, adx <= 4 ? pal.leaf[2] : pal.leaf[1], 2);
            }
          }
        });
      }
      break;
    }

    case "yew": {
      // イチイ：赤茶の剥がれ樹皮＋段々の三角形針葉シルエット（10段）＋鮮やかな赤い実
      const trunkTop = 64 + hs;
      for (let y = trunkTop; y <= groundY; y++) {
        const halfW = y >= groundY - 5 ? 4 : y >= groundY - 12 ? 3 : 2;
        drawTrunkSpan(cx, y, halfW, "peel");
      }
      setMapped(cx - 5, groundY, pal.trunk[0], 1);
      setMapped(cx + 5, groundY, pal.trunk[0], 1);

      // 針葉樹の段状三角形（10段の壮大な枝ぶり）
      const topY = 8 + hs;
      const tiers = 10;
      const mcx = mapX(cx + Math.round(cs * 0.4));
      for (let t = 0; t < tiers; t++) {
        const tierTop = topY + t * 10;
        const tierH = 13;
        const maxHalf = 3.2 + t * 2.3 + (variant === 2 ? 0.8 : 0);
        for (let row = 0; row < tierH; row++) {
          const y = tierTop + row;
          if (y >= groundY - 15) continue;
          const halfW = Math.min(
            27,
            Math.max(1, Math.round((row / (tierH - 1)) * maxHalf) + (t > 0 ? 1 : 0)),
          );
          for (let dx = -halfW; dx <= halfW; dx++) {
            const x = mcx + dx;
            if (x < 1 || x >= TREE_W - 1) continue;
            // 最下行は針葉枝先の自然なギザギザを付ける
            if (row === tierH - 1 && Math.abs(dx) < halfW - 1 && ((x + t + vp.seed) & 1) === 0) {
              continue;
            }
            const n = hash2d(x, y, vp.seed + 71);
            let col = pal.leaf[1];
            if (row >= tierH - 2 || dx > halfW - 4) col = pal.leaf[0];
            else if (dx < -halfW + 4 || (row <= 3 && dx <= 1 && n > 0.35)) col = pal.leaf[2];
            setRaw(x, y, col, 2);
          }
        }
      }

      // 赤い実（イチイの象徴）
      const berries: readonly [number, number][] = [
        [cx - 2, 24 + hs],
        [cx + 3, 33 + hs],
        [cx - 5, 42 + hs],
        [cx + 5, 49 + hs],
        [cx - 8, 57 + hs],
        [cx + 2, 62 + hs],
        [cx - 11, 69 + hs],
        [cx + 9, 73 + hs],
        [cx - 4, 79 + hs],
        [cx - 14, 86 + hs],
        [cx + 6, 89 + hs],
        [cx + 15, 95 + hs],
        [cx - 9, 98 + hs],
        [cx + 2, 102 + hs],
      ];
      for (let i = 0; i < berries.length; i++) {
        const [bx, by] = berries[i];
        if (by < groundY - 16) {
          drawAccentDot(bx, by, i % 3 === 0 ? 1 : 2);
        }
      }
      break;
    }

    default: {
      const _exhaustive: never = treeId;
      throw new Error(`Unknown treeId: ${String(_exhaustive)}`);
    }
  }

  // ピクセルアートの引き締まった外周輪郭パス（4近傍チェック）
  // 透け感のあるトネリコ・竹は幹のみ輪郭を強くし、葉が黒く潰れないようにする
  const outlineLeaves = treeId !== "ash" && treeId !== "bamboo";
  const outlineColors = new Array<string | null>(TREE_W * TREE_H).fill(null);

  for (let y = 0; y < TREE_H; y++) {
    for (let x = 0; x < TREE_W; x++) {
      const i = y * TREE_W + x;
      if (buf.kinds[i] !== 0) continue;

      let adjLeaf = false;
      let adjTrunk = false;
      if (x > 0) {
        const k = buf.kinds[i - 1];
        if (k === 2 || k === 3) adjLeaf = true;
        else if (k === 1) adjTrunk = true;
      }
      if (x < TREE_W - 1) {
        const k = buf.kinds[i + 1];
        if (k === 2 || k === 3) adjLeaf = true;
        else if (k === 1) adjTrunk = true;
      }
      if (y > 0) {
        const k = buf.kinds[i - TREE_W];
        if (k === 2 || k === 3) adjLeaf = true;
        else if (k === 1) adjTrunk = true;
      }
      if (y < TREE_H - 1) {
        const k = buf.kinds[i + TREE_W];
        if (k === 2 || k === 3) adjLeaf = true;
        else if (k === 1) adjTrunk = true;
      }

      if (adjLeaf && outlineLeaves) {
        outlineColors[i] = pal.leafOut;
      } else if (adjTrunk && y < groundY) {
        outlineColors[i] = pal.trunkOut;
      }
    }
  }

  for (let i = 0; i < outlineColors.length; i++) {
    if (outlineColors[i]) {
      buf.colors[i] = outlineColors[i];
    }
  }

  return buf;
}

const treeSpriteCache = new Map<string, HTMLCanvasElement>();

export function getTreeSprite(treeId: TreeId, variant = 0): HTMLCanvasElement {
  const v = ((Math.floor(variant) % 4) + 4) % 4;
  const key = `${treeId}:${v}`;
  const cached = treeSpriteCache.get(key);
  if (cached) return cached;

  const canvas = document.createElement("canvas");
  canvas.width = TREE_SPRITE_W;
  canvas.height = TREE_SPRITE_H;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.imageSmoothingEnabled = false;
    const buf = renderTreeBuffer(treeId, v);
    for (let y = 0; y < TREE_H; y++) {
      for (let x = 0; x < TREE_W; x++) {
        const col = buf.colors[y * TREE_W + x];
        if (!col) continue;
        ctx.fillStyle = col;
        ctx.fillRect(x * TREE_SCALE, y * TREE_SCALE, TREE_SCALE, TREE_SCALE);
      }
    }
  }

  treeSpriteCache.set(key, canvas);
  return canvas;
}
