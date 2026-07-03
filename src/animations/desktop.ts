/* Animaciones y presets para Desktop/Tablet - optimizadas y fluidas */

export const ANIMATION_VARIANTS_DESKTOP = {
  fadeIn: {
    initial: { opacity: 0 },
    animate: { opacity: 1 },
    exit: { opacity: 0 },
    transition: { duration: 0.32, ease: [0.25, 0.46, 0.45, 0.94] },
  },

  slideDown: {
    initial: { opacity: 0, y: -24 },
    animate: { opacity: 1, y: 0 },
    exit: { opacity: 0, y: -24 },
    transition: { duration: 0.34, ease: 'easeOut' },
  },

  slideUp: {
    initial: { opacity: 0, y: 24 },
    animate: { opacity: 1, y: 0 },
    exit: { opacity: 0, y: 24 },
    transition: { duration: 0.34, ease: 'easeOut' },
  },

  slideRight: {
    initial: { opacity: 0, x: -36 },
    animate: { opacity: 1, x: 0 },
    exit: { opacity: 0, x: -36 },
    transition: { duration: 0.32, ease: 'easeOut' },
  },

  scaleIn: {
    initial: { opacity: 0, scale: 0.97 },
    animate: { opacity: 1, scale: 1 },
    exit: { opacity: 0, scale: 0.97 },
    transition: { duration: 0.28, ease: 'easeOut' },
  },

  container: {
    hidden: { opacity: 0 },
    show: {
      opacity: 1,
      transition: { staggerChildren: 0.09, delayChildren: 0.12 },
    },
  },

  item: {
    hidden: { opacity: 0, y: 20 },
    show: { opacity: 1, y: 0, transition: { duration: 0.32 } },
  },
};

export const MOTION_PRESETS_DESKTOP = {
  productCard: {
    containerVariants: {
      hidden: { opacity: 0 },
      show: { opacity: 1, transition: { staggerChildren: 0.1 } },
    },
    itemVariants: {
      hidden: { opacity: 0, y: 30, scale: 0.92 },
      show: {
        opacity: 1,
        y: 0,
        scale: 1,
        transition: { type: 'spring', stiffness: 110, damping: 16 },
      },
    },
  },

  modal: {
    backdrop: { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0.22 } },
    content: { initial: { opacity: 0, scale: 0.96, y: 18 }, animate: { opacity: 1, scale: 1, y: 0 }, exit: { opacity: 0, scale: 0.96, y: 18 }, transition: { duration: 0.32, type: 'spring', stiffness: 300 } },
  },

  dropdown: { initial: { opacity: 0, y: -10, scale: 0.96 }, animate: { opacity: 1, y: 0, scale: 1 }, exit: { opacity: 0, y: -10, scale: 0.96 }, transition: { duration: 0.16, type: 'spring', stiffness: 480 } },

  toast: { initial: { opacity: 0, x: 400, scale: 0.88 }, animate: { opacity: 1, x: 0, scale: 1 }, exit: { opacity: 0, x: 400, scale: 0.88 }, transition: { duration: 0.32 } },
};

export function getCardAnimationDesktop(index: number) {
  return {
    initial: { opacity: 0, y: 28, scale: 0.97 },
    animate: { opacity: 1, y: 0, scale: 1, transition: { duration: 0.36, delay: index * 0.04, ease: 'easeOut' } },
    exit: { opacity: 0, scale: 0.92 },
    whileHover: { scale: 1.03, y: -6, transition: { duration: 0.18, type: 'spring', stiffness: 380 } },
    whileTap: { scale: 0.97 },
  };
}

export function getSmoothTransitionDesktop(duration = 0.32, delay = 0) {
  return { duration, delay, ease: [0.25, 0.46, 0.45, 0.94] };
}

export function getInteractionPropsDesktop() {
  return { whileHover: { scale: 1.02, transition: { duration: 0.18 } }, whileTap: { scale: 0.98 }, transition: { type: 'spring', stiffness: 300, damping: 30 } };
}

export function getStaggerConfigDesktop(baseDelay = 0.06) {
  return { staggerChildren: baseDelay, delayChildren: 0, ease: 'easeOut' };
}

export function getScrollAnimationDesktop() {
  return { initial: { opacity: 0, y: 40 }, whileInView: { opacity: 1, y: 0 }, viewport: { once: true, margin: '0px 0px -100px 0px' }, transition: { duration: 0.48, ease: 'easeOut' } };
}
