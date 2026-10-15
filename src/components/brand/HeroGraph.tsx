"use client";

import { useEffect, useRef } from "react";

interface Node {
  x: number;
  y: number;
  label: string;
  size: number;
  pulseDelay: number;
}

interface Edge {
  from: number;
  to: number;
}

const NODES: Node[] = [
  { x: 50, y: 20, label: "main", size: 14, pulseDelay: 0 },
  { x: 35, y: 35, label: "feature/auth", size: 10, pulseDelay: 0.5 },
  { x: 65, y: 40, label: "feat/ui", size: 10, pulseDelay: 1 },
  { x: 30, y: 55, label: "fix/bug-42", size: 8, pulseDelay: 1.5 },
  { x: 55, y: 60, label: "refactor/api", size: 10, pulseDelay: 2 },
  { x: 75, y: 25, label: "release/v2", size: 8, pulseDelay: 0.8 },
  { x: 45, y: 75, label: "docs/guide", size: 8, pulseDelay: 1.2 },
  { x: 20, y: 45, label: "", size: 6, pulseDelay: 1.8 },
  { x: 80, y: 55, label: "", size: 6, pulseDelay: 2.2 },
  { x: 60, y: 15, label: "", size: 6, pulseDelay: 0.3 },
];

const EDGES: Edge[] = [
  { from: 0, to: 1 },
  { from: 0, to: 2 },
  { from: 0, to: 5 },
  { from: 0, to: 9 },
  { from: 1, to: 3 },
  { from: 1, to: 7 },
  { from: 2, to: 4 },
  { from: 4, to: 6 },
  { from: 4, to: 8 },
  { from: 5, to: 8 },
];

export function HeroGraph() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animRef = useRef<number>(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;

    function resize() {
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      canvas.width = rect.width * dpr;
      canvas.height = rect.height * dpr;
      ctx!.scale(dpr, dpr);
    }

    resize();
    window.addEventListener("resize", resize);

    function draw(time: number) {
      if (!canvas || !ctx) return;
      const w = canvas.width / dpr;
      const h = canvas.height / dpr;

      ctx.clearRect(0, 0, w, h);

      // Draw edges
      for (const edge of EDGES) {
        const fromNode = NODES[edge.from];
        const toNode = NODES[edge.to];
        if (!fromNode || !toNode) continue;
        
        const fx = (fromNode.x / 100) * w;
        const fy = (fromNode.y / 100) * h;
        const tx = (toNode.x / 100) * w;
        const ty = (toNode.y / 100) * h;

        const gradient = ctx.createLinearGradient(fx, fy, tx, ty);
        const alpha = 0.15 + 0.1 * Math.sin(time / 2000 + edge.from);
        gradient.addColorStop(0, `rgba(0, 180, 216, ${alpha})`);
        gradient.addColorStop(0.5, `rgba(0, 180, 216, ${alpha + 0.15})`);
        gradient.addColorStop(1, `rgba(0, 180, 216, ${alpha})`);

        ctx.beginPath();
        ctx.moveTo(fx, fy);

        // Curved lines
        const mx = (fx + tx) / 2 + Math.sin(time / 3000 + edge.from) * 15;
        const my = (fy + ty) / 2 + Math.cos(time / 3000 + edge.to) * 15;
        ctx.quadraticCurveTo(mx, my, tx, ty);

        ctx.strokeStyle = gradient;
        ctx.lineWidth = 1.5;
        ctx.stroke();

        // Animated particle along edge
        const progress = ((time / 4000 + edge.from * 0.3) % 1);
        const t = progress;
        const px = (1 - t) * (1 - t) * fx + 2 * (1 - t) * t * mx + t * t * tx;
        const py = (1 - t) * (1 - t) * fy + 2 * (1 - t) * t * my + t * t * ty;

        ctx.beginPath();
        ctx.arc(px, py, 2, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(0, 229, 255, ${0.6 + 0.4 * Math.sin(time / 500)})`;
        ctx.fill();
      }

      // Draw nodes
      for (const node of NODES) {
        const nx = (node.x / 100) * w;
        const ny = (node.y / 100) * h;
        const pulse = Math.sin(time / 1500 + node.pulseDelay * Math.PI) * 0.3 + 0.7;

        // Glow
        const glowGrad = ctx.createRadialGradient(nx, ny, 0, nx, ny, node.size * 2.5);
        glowGrad.addColorStop(0, `rgba(0, 180, 216, ${0.25 * pulse})`);
        glowGrad.addColorStop(1, "rgba(0, 180, 216, 0)");
        ctx.beginPath();
        ctx.arc(nx, ny, node.size * 2.5, 0, Math.PI * 2);
        ctx.fillStyle = glowGrad;
        ctx.fill();

        // Node circle
        ctx.beginPath();
        ctx.arc(nx, ny, node.size / 2, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(0, 180, 216, ${0.8 * pulse})`;
        ctx.fill();

        // Border
        ctx.beginPath();
        ctx.arc(nx, ny, node.size / 2 + 1, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(0, 229, 255, ${0.5 * pulse})`;
        ctx.lineWidth = 1.5;
        ctx.stroke();

        // Labels
        if (node.label) {
          ctx.font = `500 ${node.size >= 10 ? 11 : 9}px var(--font-jetbrains-mono), monospace`;
          ctx.fillStyle = `rgba(240, 246, 252, ${0.85})`;
          ctx.textAlign = "center";
          ctx.fillText(node.label, nx, ny - node.size - 4);
        }
      }

      animRef.current = requestAnimationFrame(draw);
    }

    animRef.current = requestAnimationFrame(draw);

    return () => {
      window.removeEventListener("resize", resize);
      cancelAnimationFrame(animRef.current);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="w-full h-full"
      style={{ display: "block" }}
      aria-hidden="true"
    />
  );
}
