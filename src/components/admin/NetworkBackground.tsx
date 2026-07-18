import { useEffect, useRef } from 'react';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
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
    vx: (Math.random() - 0.5) * 0.35,
    vy: (Math.random() - 0.5) * 0.35,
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

    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let animationFrameId: number | null = null;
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

    const updateParticles = () => {
      particles.forEach((particle) => {
        particle.x += particle.vx;
        particle.y += particle.vy;

        if (particle.x <= particle.radius) {
          particle.x = particle.radius;
          particle.vx *= -1;
        } else if (particle.x >= width - particle.radius) {
          particle.x = width - particle.radius;
          particle.vx *= -1;
        }

        if (particle.y <= particle.radius) {
          particle.y = particle.radius;
          particle.vy *= -1;
        } else if (particle.y >= height - particle.radius) {
          particle.y = height - particle.radius;
          particle.vy *= -1;
        }
      });
    };

    const renderFrame = () => {
      clearCanvas();
      drawLinks();
      drawParticles();
    };

    const animate = () => {
      updateParticles();
      renderFrame();
      animationFrameId = window.requestAnimationFrame(animate);
    };

    const handleResize = () => {
      setCanvasSize();
      if (particles.length === 0) {
        resetParticles();
      }
    };

    setCanvasSize();
    resetParticles();

    if (mediaQuery.matches) {
      renderFrame();
    } else {
      animate();
    }

    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      if (animationFrameId !== null) {
        window.cancelAnimationFrame(animationFrameId);
      }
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
