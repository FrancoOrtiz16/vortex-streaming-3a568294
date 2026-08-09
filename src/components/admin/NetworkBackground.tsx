const BACKGROUND_COLOR = 'var(--admin-bg, #050508)';

export function NetworkBackground() {
  return (
    <div
      aria-hidden="true"
      style={{
        position: 'fixed',
        inset: 0,
        pointerEvents: 'none',
        zIndex: 0,
        background: BACKGROUND_COLOR,
      }}
    />
  );
}
