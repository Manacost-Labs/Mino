import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createCanvas, ImageData, loadImage } from "@napi-rs/canvas";

function parseMesh(source) {
  const vertices = [];
  const uv = [];
  const triangles = [];
  for (const line of source.split("\n")) {
    const [type, ...values] = line.trim().split(/\s+/);
    if (type === "v") vertices.push(values.map(Number));
    if (type === "vt") uv.push(values.map(Number));
    if (type === "f") {
      const corners = values.map((value) => value.split("/").slice(0, 2).map((id) => Number(id) - 1));
      for (let index = 1; index < corners.length - 1; index++) {
        triangles.push([corners[0], corners[index], corners[index + 1]]);
      }
    }
  }
  return { vertices, uv, triangles };
}

function paintTriangle(pixels, width, height, points, uv, texture, opacity) {
  const [[ax, ay], [bx, by], [cx, cy]] = points;
  const dx = bx - ax;
  const dy = by - ay;
  const ex = cx - ax;
  const ey = cy - ay;
  const determinant = dx * ey - dy * ex;
  if (Math.abs(determinant) < 0.01) return;

  const left = Math.max(0, Math.floor(Math.min(ax, bx, cx)));
  const right = Math.min(width, Math.ceil(Math.max(ax, bx, cx)) + 1);
  const top = Math.max(0, Math.floor(Math.min(ay, by, cy)));
  const bottom = Math.min(height, Math.ceil(Math.max(ay, by, cy)) + 1);
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) {
      const relX = x + 0.5 - ax;
      const relY = y + 0.5 - ay;
      const b = (ey * relX - ex * relY) / determinant;
      const c = (dx * relY - dy * relX) / determinant;
      const a = 1 - b - c;
      if (a < 0 || b < 0 || c < 0) continue;

      const u = a * uv[0][0] + b * uv[1][0] + c * uv[2][0];
      const v = a * uv[0][1] + b * uv[1][1] + c * uv[2][1];
      const tx = Math.trunc((u - Math.floor(u)) * (texture.width - 1));
      const ty = Math.trunc((1 - Math.min(1, Math.max(0, v))) * (texture.height - 1));
      const alpha = Math.trunc(texture.data[(ty * texture.width + tx) * 4] * opacity);
      const pixel = (y * width + x) * 4;
      if (alpha <= pixels[pixel + 3]) continue;
      pixels[pixel] = pixels[pixel + 1] = pixels[pixel + 2] = 255;
      pixels[pixel + 3] = alpha;
    }
  }
}

export async function renderWind(client, width, height, scale) {
  const [obj, image] = await Promise.all([
    readFile(join(client, "wind-curl.obj"), "utf8"),
    loadImage(join(client, "wind1.png")),
  ]);
  const mesh = parseMesh(obj);
  const textureCanvas = createCanvas(image.width, image.height);
  const textureContext = textureCanvas.getContext("2d");
  textureContext.drawImage(image, 0, 0);
  const texture = textureContext.getImageData(0, 0, image.width, image.height);
  const pixels = new Uint8ClampedArray(width * height * 4);
  const passes = [
    { angle: -0.31, x: -0.045, y: -0.07, opacity: 0.90 },
    { angle: Math.PI - 0.31, x: 0.03, y: 0.11, opacity: 0.68 },
  ];

  for (const { angle, x, y, opacity } of passes) {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const points = mesh.vertices.map(([vx, vy, vz]) => {
      const projectedY = -vz - 0.30 * vy;
      return [
        ((vx * cos - projectedY * sin + x) * 92 + 150) * scale,
        ((vx * sin + projectedY * cos + y) * 113 + 156) * scale,
      ];
    });
    for (const face of mesh.triangles) {
      paintTriangle(
        pixels, width, height,
        face.map(([index]) => points[index]),
        face.map(([, index]) => mesh.uv[index]),
        texture, opacity,
      );
    }
  }

  const layer = createCanvas(width, height);
  layer.getContext("2d").putImageData(new ImageData(pixels, width, height), 0, 0);
  return layer;
}
