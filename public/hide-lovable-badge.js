(function hideLovableBadgeBeforeLoad() {
  const LOVABLE_SELECTOR = [
    '[id="lovable-badge-cta"]',
    '[id="lovable-badge"]',
    '[class*="lovable-badge"]',
    '[class*="lovable"]',
    '[data-testid="lovable-badge"]',
    '[aria-label="Edit with Lovable"]'
  ].join(', ');

  const injectedStyle = document.createElement('style');
  injectedStyle.setAttribute('id', 'lovable-badge-hide-preload');
  injectedStyle.textContent = [
    '[id="lovable-badge-cta"] { display: none !important; }',
    '[id="lovable-badge"] { display: none !important; }',
    '[class*="lovable-badge"] { display: none !important; }',
    '[class*="lovable"] { display: none !important; }',
    '[data-testid="lovable-badge"] { display: none !important; }',
    '[aria-label="Edit with Lovable"] { display: none !important; }'
  ].join('\n');

  const removeLovableBadge = () => {
    const nodes = document.querySelectorAll(LOVABLE_SELECTOR);
    nodes.forEach((node) => {
      if (node && node.parentNode) {
        node.parentNode.removeChild(node);
      }
    });
  };

  try {
    if (document.head) {
      document.head.appendChild(injectedStyle);
    }

    removeLovableBadge();

    const observer = new MutationObserver(() => {
      removeLovableBadge();
    });

    if (document.documentElement) {
      observer.observe(document.documentElement, {
        childList: true,
        subtree: true
      });
    }
  } catch (_error) {
    // En navegación muy restrictiva, no rompe la carga principal.
  }
})();
