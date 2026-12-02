import React from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ShoppingCart, Store } from 'lucide-react';

export type StoreLoadStage = 'auth' | 'stores' | 'opening';

interface StoreLoadingCinematicProps {
  stage: StoreLoadStage;
  storeName?: string;
  branchCount?: number;
}

const EASE_OUT_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];

export const StoreLoadingCinematic: React.FC<StoreLoadingCinematicProps> = ({
  stage,
  storeName,
  branchCount,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const isOpening = stage === 'opening';

  const headline =
    stage === 'auth'
      ? 'Verifying workspace session'
      : stage === 'stores'
        ? 'Locating stores & branch inventory'
        : storeName
          ? `Opening ${storeName}`
          : 'Opening store workspace';

  const subtitle =
    stage === 'opening' && typeof branchCount === 'number' && branchCount > 0
      ? `${branchCount} ${branchCount === 1 ? 'branch location' : 'branch locations'} ready · POS & live stock synced`
      : 'POS Billing · Live Inventory · Multi-Branch Sync';

  const progressScale = stage === 'auth' ? 0.36 : stage === 'stores' ? 0.74 : 1;

  return (
    <motion.div
      key="store-cinematic-overlay"
      initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 1 }}
      animate={{ opacity: 1 }}
      exit={
        prefersReducedMotion
          ? { opacity: 0, transition: { duration: 0.25 } }
          : {
              opacity: 0,
              scale: 1.06,
              filter: 'blur(6px)',
              transition: { duration: 0.45, ease: EASE_OUT_EXPO },
            }
      }
      className="fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 select-none px-6"
      role="status"
      aria-live="polite"
      aria-label={headline}
    >
      {/* Ambient Architectural Spotlight */}
      <motion.div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 flex items-center justify-center"
        animate={
          prefersReducedMotion
            ? { opacity: 0.5 }
            : isOpening
              ? { opacity: 1, scale: 1.35 }
              : { opacity: [0.45, 0.7, 0.45], scale: [0.96, 1.04, 0.96] }
        }
        transition={
          isOpening
            ? { duration: 0.65, ease: EASE_OUT_EXPO }
            : { duration: 3.2, repeat: Infinity, ease: 'easeInOut' }
        }
      >
        <div className="h-[440px] w-[440px] rounded-full bg-radial from-teal-500/20 via-teal-600/8 to-transparent dark:from-teal-400/20 dark:via-teal-500/8" />
      </motion.div>

      {/* Center Cinematic Stage */}
      <div className="relative z-10 w-full max-w-md flex flex-col items-center">
        {/* Wordmark */}
        <motion.div
          initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: EASE_OUT_EXPO }}
          className="mb-10 text-center"
        >
          <span className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            LedgerCart
          </span>
        </motion.div>

        {/* Cart & Storefront Animation Arena */}
        <div className="relative w-full h-44 flex items-end justify-center overflow-hidden">
          {/* Perspective Aisle Track Lines */}
          <div className="absolute inset-x-4 bottom-4 h-10 overflow-hidden pointer-events-none">
            <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-slate-300 dark:via-slate-700 to-transparent" />
            {!prefersReducedMotion && (
              <motion.div
                className="absolute top-3 left-0 flex gap-8 will-change-transform"
                animate={
                  isOpening
                    ? { x: -160, opacity: 0 }
                    : { x: [0, -88] }
                }
                transition={
                  isOpening
                    ? { duration: 0.5, ease: EASE_OUT_EXPO }
                    : { duration: 0.9, repeat: Infinity, ease: 'linear' }
                }
              >
                {Array.from({ length: 12 }).map((_, idx) => (
                  <span
                    key={idx}
                    className="h-0.5 w-14 rounded-full bg-slate-200/90 dark:bg-slate-800/90 shrink-0"
                  />
                ))}
              </motion.div>
            )}
          </div>

          {/* Storefront Pavilion (Right/Center Anchor) */}
          <motion.div
            initial={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.88, y: 14 }
            }
            animate={
              isOpening && !prefersReducedMotion
                ? { opacity: 1, scale: 1.09, y: 0 }
                : { opacity: 1, scale: 1, y: 0 }
            }
            transition={{ duration: 0.55, ease: EASE_OUT_EXPO }}
            className="relative z-10 mb-5 ml-16 sm:ml-24 flex flex-col items-center"
          >
            {/* Storefront Canopy & Illuminated Frame */}
            <div className="relative w-32 h-32 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-lg shadow-slate-900/5 dark:shadow-black/40 overflow-hidden flex flex-col">
              {/* Architectural Awning */}
              <div className="h-6 w-full bg-teal-700 dark:bg-teal-600 flex items-center justify-center relative z-20">
                <div className="w-full h-full flex opacity-25">
                  <div className="flex-1 bg-white/30" />
                  <div className="flex-1" />
                  <div className="flex-1 bg-white/30" />
                  <div className="flex-1" />
                  <div className="flex-1 bg-white/30" />
                </div>
              </div>

              {/* Store Interior & Sliding Doors */}
              <div className="relative flex-1 flex items-center justify-center overflow-hidden bg-slate-100 dark:bg-slate-950">
                {/* Interior Warm Teal Bloom */}
                <motion.div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-t from-teal-500/35 via-emerald-400/15 to-transparent"
                  animate={{
                    opacity: isOpening ? 1 : 0.35,
                    scale: isOpening ? 1.15 : 0.95,
                  }}
                  transition={{ duration: 0.5, ease: EASE_OUT_EXPO }}
                />

                {/* Store Icon Revealed Inside */}
                <motion.div
                  animate={
                    prefersReducedMotion
                      ? { opacity: 1 }
                      : isOpening
                        ? { scale: 1.15, y: -2, opacity: 1 }
                        : { scale: 0.94, y: 0, opacity: 0.85 }
                  }
                  transition={{ duration: 0.5, ease: EASE_OUT_EXPO }}
                  className="relative z-10 flex items-center justify-center"
                >
                  <Store className="w-10 h-10 text-teal-700 dark:text-teal-400 stroke-[1.75]" />
                </motion.div>

                {/* Left Sliding Door Shutter */}
                <motion.div
                  aria-hidden="true"
                  className="absolute inset-y-0 left-0 w-1/2 z-20 border-r border-slate-200/80 dark:border-slate-700/80 bg-white/85 dark:bg-slate-900/90 backdrop-blur-[2px]"
                  initial={{ x: '0%' }}
                  animate={
                    prefersReducedMotion
                      ? { opacity: isOpening ? 0 : 1 }
                      : isOpening
                        ? { x: '-102%' }
                        : stage === 'stores'
                          ? { x: '-14%' }
                          : { x: '0%' }
                  }
                  transition={{ duration: 0.58, ease: EASE_OUT_EXPO }}
                />

                {/* Right Sliding Door Shutter */}
                <motion.div
                  aria-hidden="true"
                  className="absolute inset-y-0 right-0 w-1/2 z-20 border-l border-slate-200/80 dark:border-slate-700/80 bg-white/85 dark:bg-slate-900/90 backdrop-blur-[2px]"
                  initial={{ x: '0%' }}
                  animate={
                    prefersReducedMotion
                      ? { opacity: isOpening ? 0 : 1 }
                      : isOpening
                        ? { x: '102%' }
                        : stage === 'stores'
                          ? { x: '14%' }
                          : { x: '0%' }
                  }
                  transition={{ duration: 0.58, ease: EASE_OUT_EXPO }}
                />
              </div>
            </div>
          </motion.div>

          {/* Animated Shopping Cart Rolling Toward the Storefront */}
          <motion.div
            initial={
              prefersReducedMotion
                ? { opacity: 0, x: -42 }
                : { opacity: 0, x: -165, scale: 0.88 }
            }
            animate={
              prefersReducedMotion
                ? { opacity: isOpening ? 0 : 1, x: -42 }
                : isOpening
                  ? {
                      opacity: [1, 1, 0],
                      x: 92,
                      scale: [1, 1.05, 0.82],
                      rotate: 4,
                    }
                  : stage === 'stores'
                    ? {
                        opacity: 1,
                        x: -36,
                        scale: 1,
                        rotate: [0, 3, 1.5],
                      }
                    : {
                        opacity: 1,
                        x: -88,
                        scale: 0.96,
                        rotate: 2,
                      }
            }
            transition={
              isOpening
                ? { duration: 0.56, ease: EASE_OUT_EXPO }
                : { duration: 0.75, ease: EASE_OUT_EXPO }
            }
            className="absolute bottom-6 left-1/2 -translate-x-1/2 z-20 flex items-center"
          >
            {/* Speed Motion Trails Behind Cart */}
            {!prefersReducedMotion && (
              <motion.div
                aria-hidden="true"
                className="mr-2.5 flex flex-col gap-1.5 items-end"
                animate={
                  isOpening
                    ? { opacity: 0, x: -16 }
                    : { opacity: [0.3, 0.85, 0.3], x: [0, -6, 0] }
                }
                transition={
                  isOpening
                    ? { duration: 0.25 }
                    : { duration: 0.75, repeat: Infinity, ease: 'easeInOut' }
                }
              >
                <span className="h-0.5 w-7 rounded-full bg-teal-600/60 dark:bg-teal-400/60" />
                <span className="h-0.5 w-10 rounded-full bg-teal-500/40 dark:bg-teal-400/40" />
                <span className="h-0.5 w-5 rounded-full bg-teal-600/50 dark:bg-teal-400/50" />
              </motion.div>
            )}

            {/* Cart Carriage */}
            <motion.div
              animate={
                prefersReducedMotion || isOpening
                  ? { y: 0 }
                  : { y: [0, -2.5, 0] }
              }
              transition={{ duration: 0.55, repeat: Infinity, ease: 'easeInOut' }}
              className="w-14 h-14 rounded-2xl border border-teal-600/30 dark:border-teal-400/30 bg-teal-700 text-white shadow-lg shadow-teal-900/20 flex items-center justify-center"
            >
              <ShoppingCart className="w-6 h-6 stroke-[2]" />
            </motion.div>
          </motion.div>
        </div>

        {/* Clean Unboxed Status Typography */}
        <div className="mt-6 w-full max-w-xs text-center space-y-3">
          <div className="h-6 overflow-hidden flex items-center justify-center">
            <AnimatePresence mode="wait">
              <motion.p
                key={headline}
                initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
                transition={{ duration: 0.22, ease: EASE_OUT_EXPO }}
                className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate"
              >
                {headline}
              </motion.p>
            </AnimatePresence>
          </div>

          {/* Compositor-Only Progress Rail */}
          <div className="h-1 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <motion.div
              className="h-full w-full origin-left rounded-full bg-teal-700 dark:bg-teal-500"
              initial={{ scaleX: 0.12 }}
              animate={{ scaleX: progressScale }}
              transition={{ duration: 0.45, ease: EASE_OUT_EXPO }}
            />
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400">
            {subtitle}
          </p>
        </div>
      </div>
    </motion.div>
  );
};
