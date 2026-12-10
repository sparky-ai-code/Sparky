import { memo } from "react";
import { Alert, AlertAction, AlertDescription } from "../ui/alert";
import { Button } from "../ui/button";
import { CircleAlertIcon, LoaderIcon, RefreshCwIcon, XIcon } from "../Hugeicons";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

export const ThreadErrorBanner = memo(function ThreadErrorBanner({
  error,
  onDismiss,
  onRetry,
  isRetrying = false,
}: {
  error: string | null;
  onDismiss?: () => void;
  /** Present only when the latest turn failed and the thread can take a retry. */
  onRetry?: (() => void) | undefined;
  isRetrying?: boolean;
}) {
  if (!error) return null;
  return (
    <div className="mx-auto w-fit max-w-[min(48rem,calc(100%-2rem))] pt-3">
      <Alert variant="error">
        <CircleAlertIcon />
        <AlertDescription>
          <Tooltip>
            <TooltipTrigger render={<div className="line-clamp-3" />}>{error}</TooltipTrigger>
            <TooltipPopup side="top" className="max-w-96 whitespace-pre-wrap">
              {error}
            </TooltipPopup>
          </Tooltip>
        </AlertDescription>
        {onRetry && (
          <AlertAction>
            <Button
              variant="ghost"
              size="xs"
              aria-label="Retry last turn"
              disabled={isRetrying}
              onClick={onRetry}
            >
              {isRetrying ? (
                <LoaderIcon className="animate-spin" aria-hidden />
              ) : (
                <RefreshCwIcon aria-hidden />
              )}
              Retry
            </Button>
          </AlertAction>
        )}
        {onDismiss && (
          <AlertAction>
            <Button variant="ghost" size="icon-xs" aria-label="Dismiss error" onClick={onDismiss}>
              <XIcon className="text-destructive" />
            </Button>
          </AlertAction>
        )}
      </Alert>
    </div>
  );
});
