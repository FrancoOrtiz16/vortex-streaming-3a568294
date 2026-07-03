import { useResponsive } from './useResponsive';
import {
  ANIMATION_VARIANTS_DESKTOP,
  getCardAnimationDesktop,
  getSmoothTransitionDesktop,
  getInteractionPropsDesktop,
  getStaggerConfigDesktop,
  getScrollAnimationDesktop,
  MOTION_PRESETS_DESKTOP,
} from '@/animations/desktop';
import {
  ANIMATION_VARIANTS_MOBILE,
  getCardAnimationMobile,
  getSmoothTransitionMobile,
  getInteractionPropsMobile,
  getStaggerConfigMobile,
  getScrollAnimationMobile,
  MOTION_PRESETS_MOBILE,
} from '@/animations/mobile';

/**
 * Hook para obtener configuración segura de animaciones basada en dispositivo
 * Ahora separa las implementaciones entre móvil y desktop usando módulos independientes
 */
export function useOptimizedMotion() {
  const { shouldAnimateOnDevice, isMobile } = useResponsive();

  const isDesktop = !isMobile;

  const ANIMATION_VARIANTS = isDesktop ? ANIMATION_VARIANTS_DESKTOP : ANIMATION_VARIANTS_MOBILE;
  const MOTION_PRESETS = isDesktop ? MOTION_PRESETS_DESKTOP : MOTION_PRESETS_MOBILE;

  const getSafeVariant = (variant: any) => {
    if (!shouldAnimateOnDevice) return null;
    return variant;
  };

  const getStaggerConfig = (itemCount: number, baseDelay = 0.05) => {
    if (!shouldAnimateOnDevice) return { staggerChildren: 0, delayChildren: 0 };
    return isDesktop ? getStaggerConfigDesktop(baseDelay) : getStaggerConfigMobile();
  };

  const getSmoothTransition = (duration = 0.3, delay = 0) => {
    if (!shouldAnimateOnDevice) return { duration: 0, delay: 0 };
    return isDesktop ? getSmoothTransitionDesktop(duration, delay) : getSmoothTransitionMobile();
  };

  const getInteractionProps = () => {
    if (!shouldAnimateOnDevice) return { whileHover: {}, whileTap: {}, transition: {} };
    return isDesktop ? getInteractionPropsDesktop() : getInteractionPropsMobile();
  };

  const getCardAnimation = (index: number) => {
    if (!shouldAnimateOnDevice) return {};
    return isDesktop ? getCardAnimationDesktop(index) : getCardAnimationMobile(index);
  };

  const getScrollAnimation = () => {
    if (!shouldAnimateOnDevice) return { initial: false, whileInView: false };
    return isDesktop ? getScrollAnimationDesktop() : getScrollAnimationMobile();
  };

  return {
    shouldAnimateOnDevice,
    isMobile,
    getSafeVariant,
    getStaggerConfig,
    getSmoothTransition,
    getInteractionProps,
    getCardAnimation,
    getScrollAnimation,
    ANIMATION_VARIANTS,
    MOTION_PRESETS,
  };
}

export function useWillChange(shouldAnimate: boolean) {
  const willChangeProps = {
    style: {
      willChange: shouldAnimate ? 'transform, opacity' : 'auto',
      contain: shouldAnimate ? 'paint' : 'auto',
    } as React.CSSProperties,
  };

  return willChangeProps;
}
