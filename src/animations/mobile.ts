/* Animaciones para Mobile - minimalistas y no intrusivas para evitar problemas de render */

// Variants ligeros que no ocultan el contenido en ningún caso
export const ANIMATION_VARIANTS_MOBILE = {
  fadeIn: {
    // Para móvil preferimos no usar initial/animate complejos; dejamos props vacíos
  },

  slideDown: {},
  slideUp: {},
  slideRight: {},

  scaleIn: {},

  container: {
    hidden: { opacity: 1 },
    show: { opacity: 1 },
  },

  item: {
    hidden: { opacity: 1 },
    show: { opacity: 1 },
  },
};

export const MOTION_PRESETS_MOBILE = {
  productCard: {
    containerVariants: { hidden: { opacity: 1 }, show: { opacity: 1 } },
    itemVariants: { hidden: { opacity: 1 }, show: { opacity: 1 } },
  },

  modal: {
    backdrop: { initial: { opacity: 0.9 }, animate: { opacity: 0.9 }, exit: { opacity: 0.9 }, transition: { duration: 0 } },
    content: { initial: false as any, animate: false as any, exit: false as any, transition: { duration: 0 } },
  },

  dropdown: { initial: false as any, animate: false as any, exit: false as any, transition: { duration: 0 } },

  toast: { initial: { opacity: 1 }, animate: { opacity: 1 }, exit: { opacity: 1 }, transition: { duration: 0 } },
};

export function getCardAnimationMobile(_index: number) {
  // Devuelve un objeto vacío para que las props no afecten el layout ni oculten contenido
  return {};
}

export function getSmoothTransitionMobile() {
  return { duration: 0, delay: 0 };
}

export function getInteractionPropsMobile() {
  // Interacciones mínimas para no degradar rendimiento
  return { whileHover: {}, whileTap: {}, transition: {} };
}

export function getStaggerConfigMobile() {
  return { staggerChildren: 0, delayChildren: 0 };
}

export function getScrollAnimationMobile() {
  // Evitar whileInView en móvil; devolver propiedades neutras
  return { initial: false, whileInView: false } as any;
}
