import { useState } from 'react';
import { Download, Share, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import { Button, Card, Dialog } from './ui';

export function PWAInstallPrompt() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const isOnline = useOnlineStatus();
  const [dismissed, setDismissed] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  return (
    <>
      {!isOnline && (
        <div
          className="mb-4 flex items-center gap-2.5 rounded-er-md border border-er-warning-border bg-er-warning-bg px-4 py-2.5 text-xs font-medium text-er-warning-fg"
          role="status"
        >
          <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Offline Mode · GPS tracking works normally without internet.
          </span>
        </div>
      )}

      {!isInstalled && !dismissed && (isInstallable || isIOS) && (
        <Card
          padding="sm"
          className="mb-5 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="min-w-0">
            <div className="text-sm font-semibold text-er-primary">
              Install ExactRun App
            </div>
            <div className="er-caption">
              Launch full-screen from your home screen.
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {isInstallable ? (
              <Button
                variant="primary"
                size="sm"
                onClick={() => void install()}
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>Install App</span>
              </Button>
            ) : (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setShowIOSGuide(true)}
              >
                <Share className="h-4 w-4" aria-hidden="true" />
                <span>Add to Home Screen</span>
              </Button>
            )}

            <Button
              variant="ghost"
              size="icon"
              onClick={() => setDismissed(true)}
              aria-label="Dismiss install prompt"
              className="text-er-muted"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </Card>
      )}

      {showIOSGuide && (
        <Dialog
          title="Install ExactRun on iOS"
          ariaLabel="Install ExactRun on iPhone or iPad"
          closeLabel="Close iOS install guide"
          maxWidth="sm"
          onClose={() => setShowIOSGuide(false)}
          footer={
            <Button
              variant="primary"
              size="md"
              fullWidth
              onClick={() => setShowIOSGuide(false)}
            >
              Got It
            </Button>
          }
        >
          <ol className="space-y-2.5 text-sm leading-relaxed text-er-secondary">
            <li>1. Tap the Share icon in the Safari toolbar.</li>
            <li>2. Scroll down and tap Add to Home Screen.</li>
            <li>3. Tap Add to launch ExactRun standalone.</li>
          </ol>
        </Dialog>
      )}
    </>
  );
}
