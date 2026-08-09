import { useEffect, useRef } from 'react';

interface Particle {
  x: number;
  y: number;
  radius: number;
}

const PARTICLE_COUNT = 28;
const LINK_DISTANCE = 130;
const BACKGROUND_COLOR = '#030303';
const PARTICLE_COLOR = 'rgba(159,225,203,0.85)';
const LINE_COLOR = '93,202,165';

function createParticle(width: number, height: number): Particle {
  return {
    x: Math.random() * width,
    y: Math.random() * height,
    radius: Math.random() * 1.3 + 0.6,
  };
}

function distance(p1: Particle, p2: Particle) {
  const dx = p1.x - p2.x;
  const dy = p1.y - p2.y;
  return Math.sqrt(dx * dx + dy * dy);
}

export function NetworkBackground() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let particles: Particle[] = [];
    let width = 0;
    let height = 0;

    const setCanvasSize = () => {
      const dpr = window.devicePixelRatio || 1;
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const resetParticles = () => {
      particles = Array.from({ length: PARTICLE_COUNT }, () => createParticle(width, height));
    };

    const clearCanvas = () => {
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = BACKGROUND_COLOR;
      ctx.fillRect(0, 0, width, height);
    };

    const drawParticles = () => {
      ctx.fillStyle = PARTICLE_COLOR;
      particles.forEach((particle) => {
        ctx.beginPath();
        ctx.arc(particle.x, particle.y, particle.radius, 0, Math.PI * 2);
        ctx.fill();
      });
    };

    const drawLinks = () => {
      ctx.lineWidth = 1;
      particles.forEach((source, sourceIndex) => {
        for (let targetIndex = sourceIndex + 1; targetIndex < particles.length; targetIndex += 1) {
          const target = particles[targetIndex];
          const dist = distance(source, target);
          if (dist >= LINK_DISTANCE) continue;
          const alpha = 1 - dist / LINK_DISTANCE;
          ctx.strokeStyle = `rgba(${LINE_COLOR}, ${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.moveTo(source.x, source.y);
          ctx.lineTo(target.x, target.y);
          ctx.stroke();
        }
      });
    };

    const renderFrame = () => {
      clearCanvas();
      drawLinks();
      drawParticles();
    };

    const handleResize = () => {
      setCanvasSize();
      if (particles.length === 0) {
        resetParticles();
      }
      renderFrame();
    };

    setCanvasSize();
    resetParticles();
    renderFrame();

    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        width: '100vw',
        height: '100vh',
        pointerEvents: 'none',
        zIndex: 0,
        background: BACKGROUND_COLOR,
      }}
    />
  );
}
