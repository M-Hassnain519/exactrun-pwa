import { Smartphone } from 'lucide-react';
import { Button, Dialog, Divider } from './ui';

interface ScreenAwakeNoticeModalProps {
  onDismiss: () => void;
}

export function ScreenAwakeNoticeModal({
  onDismiss,
}: ScreenAwakeNoticeModalProps) {
  return (
    <Dialog
      title="Keep Screen On During Runs"
      subtitle="Recommended for reliable GPS tracking"
      titleId="screen-awake-notice-title"
      closeLabel="Close notice"
      icon={<Smartphone className="h-5 w-5" />}
      maxWidth="md"
      zIndexClass="z-[10000]"
      onClose={onDismiss}
      bodyClassName="space-y-3.5 px-5 py-5 text-sm leading-relaxed text-er-secondary"
      footer={
        <Button
          variant="primary"
          size="md"
          className="w-full sm:w-auto"
          onClick={onDismiss}
        >
          Got it
        </Button>
      }
    >
      <p>
        After starting a run,{' '}
        <span className="font-semibold text-er-primary">
          locking or turning off your screen or minimizing the app is not preferred
        </span>
        , as mobile browsers can pause or throttle background GPS updates.
      </p>

      <p>
        Keep{' '}
        <span className="font-semibold text-er-primary">Screen Awake</span>{' '}
        enabled and leave your screen on while running so ExactRun can record your distance, pace, and splits accurately.
      </p>

      <Divider />

      <p>
        <span className="font-semibold text-er-primary">
          If any location or GPS issue occurs:
        </span>{' '}
        do not lock or minimize your phone. Keep the screen on and stay in ExactRun so your GPS signal can recover smoothly.
      </p>
    </Dialog>
  );
}
