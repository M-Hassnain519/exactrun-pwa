import { ReactNode, TouchEvent, useEffect, useRef, useState } from 'react';
import { PRIMARY_TABS, PrimaryTab } from './BottomNav';

interface SwipeTabViewProps {
  activeTab: PrimaryTab;
  onChangeTab: (tab: PrimaryTab) => void;
  renderTab: (tab: PrimaryTab, isActive: boolean) => ReactNode;
}

interface TouchGestureState {
  tracking: boolean;
  startX: number;
  startY: number;
  startTime: number;
  lastDx: number;
  axis: 'x' | 'y' | null;
}

const INITIAL_GESTURE: TouchGestureState = {
  tracking: false,
  startX: 0,
  startY: 0,
  startTime: 0,
  lastDx: 0,
  axis: null,
};

export function SwipeTabView({
  activeTab,
  onChangeTab,
  renderTab,
}: SwipeTabViewProps) {
  const activeIndex = Math.max(
    0,
    PRIMARY_TABS.findIndex((t) => t.id === activeTab)
  );
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const gestureRef = useRef<TouchGestureState>({ ...INITIAL_GESTURE });
  const prevIndexRef = useRef<number>(activeIndex);
  const settleTimerRef = useRef<number | null>(null);

  const [dragOffsetPx, setDragOffsetPx] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [transitionRange, setTransitionRange] = useState<[number, number]>([
    activeIndex,
    activeIndex,
  ]);

  const startSettleWindow = (fromIdx: number, toIdx: number) => {
    const low = Math.min(fromIdx, toIdx);
    const high = Math.max(fromIdx, toIdx);
    setTransitionRange([low, high]);
    setIsTransitioning(true);
    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current);
    }
    settleTimerRef.current = window.setTimeout(() => {
      setIsTransitioning(false);
      setTransitionRange([toIdx, toIdx]);
      settleTimerRef.current = null;
    }, 320);
  };

  useEffect(() => {
    const prevIdx = prevIndexRef.current;
    if (prevIdx !== activeIndex) {
      startSettleWindow(prevIdx, activeIndex);
      prevIndexRef.current = activeIndex;
      window.scrollTo({ top: 0, behavior: 'auto' });
      // Trigger resize after slide settles so Leaflet RouteMap recalculates viewport cleanly
      const resizeId = window.setTimeout(() => {
        window.dispatchEvent(new Event('resize'));
      }, 310);
      return () => window.clearTimeout(resizeId);
    }
  }, [activeIndex]);

  useEffect(() => {
    return () => {
      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current);
      }
    };
  }, []);

  const isSwipeBlockedTarget = (target: EventTarget | null): boolean => {
    if (!(target instanceof Element)) return false;
    return Boolean(
      target.closest(
        '.exactrun-map, .leaflet-container, input, textarea, select, [data-no-swipe="true"]'
      )
    );
  };

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1 || isSwipeBlockedTarget(e.target)) {
      gestureRef.current = { ...INITIAL_GESTURE };
      return;
    }

    const touch = e.touches[0];
    gestureRef.current = {
      tracking: true,
      startX: touch.clientX,
      startY: touch.clientY,
      startTime: Date.now(),
      lastDx: 0,
      axis: null,
    };
  };

  const handleTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    const gesture = gestureRef.current;
    if (!gesture.tracking || e.touches.length !== 1) return;

    const touch = e.touches[0];
    const dx = touch.clientX - gesture.startX;
    const dy = touch.clientY - gesture.startY;

    if (gesture.axis === null) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;

      if (Math.abs(dx) > Math.abs(dy) * 1.25) {
        gesture.axis = 'x';
        setIsDragging(true);
      } else {
        gesture.axis = 'y';
        gesture.tracking = false;
        return;
      }
    }

    if (gesture.axis === 'x') {
      const atLeftEdge = activeIndex === 0 && dx > 0;
      const atRightEdge = activeIndex === PRIMARY_TABS.length - 1 && dx < 0;
      const dampedDx = atLeftEdge || atRightEdge ? dx * 0.24 : dx;
      gesture.lastDx = dx;
      setDragOffsetPx(dampedDx);
    }
  };

  const finishSwipe = () => {
    const gesture = gestureRef.current;
    if (!gesture.tracking && gesture.axis !== 'x') {
      gestureRef.current = { ...INITIAL_GESTURE };
      return;
    }

    const wasHorizontal = gesture.axis === 'x';
    const dx = gesture.lastDx;
    const elapsedMs = Math.max(16, Date.now() - gesture.startTime);
    const velocityX = dx / elapsedMs;

    gestureRef.current = { ...INITIAL_GESTURE };
    setIsDragging(false);
    setDragOffsetPx(0);

    if (!wasHorizontal) return;

    const width = viewportRef.current?.offsetWidth || 360;
    const distanceThreshold = Math.min(80, width * 0.22);
    const velocityThreshold = 0.35;

    let nextIndex = activeIndex;
    if ((dx < -distanceThreshold || velocityX < -velocityThreshold) && activeIndex < PRIMARY_TABS.length - 1) {
      nextIndex = activeIndex + 1;
    } else if ((dx > distanceThreshold || velocityX > velocityThreshold) && activeIndex > 0) {
      nextIndex = activeIndex - 1;
    }

    if (nextIndex !== activeIndex) {
      onChangeTab(PRIMARY_TABS[nextIndex].id);
    } else {
      startSettleWindow(activeIndex, activeIndex);
    }
  };

  return (
    <div
      ref={viewportRef}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={finishSwipe}
      onTouchCancel={finishSwipe}
      className="w-full overflow-x-hidden"
    >
      <div
        className={`flex w-full items-start will-change-transform ${
          isDragging
            ? 'transition-none'
            : 'transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]'
        }`}
        style={{
          transform: `translate3d(calc(-${activeIndex * 100}% + ${dragOffsetPx}px), 0, 0)`,
        }}
      >
        {PRIMARY_TABS.map((tab, idx) => {
          const isActive = idx === activeIndex;
          const isAdjacentWhileDragging =
            isDragging && Math.abs(idx - activeIndex) <= 1;
          const isWithinTransition =
            isTransitioning &&
            idx >= transitionRange[0] &&
            idx <= transitionRange[1];
          const keepFullHeight =
            isActive || isAdjacentWhileDragging || isWithinTransition;

          return (
            <div
              key={tab.id}
              aria-hidden={!isActive}
              className={`w-full shrink-0 ${
                keepFullHeight
                  ? 'min-h-[420px]'
                  : 'max-h-[420px] overflow-hidden opacity-0 pointer-events-none select-none'
              }`}
            >
              {renderTab(tab.id, isActive)}
            </div>
          );
        })}
      </div>
    </div>
  );
}
