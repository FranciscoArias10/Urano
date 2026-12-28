import React from 'react';

export interface ProgressBarScreenProps {
  message?: string;
  isFadingOut?: boolean;
}

/**
 * Loading screen shown while the workspace is being prepared. `index.html` draws the same one
 * before the app loads, so the change between them is not noticeable.
 */
export const ProgressBarScreen: React.FC<ProgressBarScreenProps> = ({
  message,
  isFadingOut = false,
}) => {
  return (
    <div
      className={`urano-loading${isFadingOut ? ' is-fading-out' : ''}`}
      role="progressbar"
      aria-label={message || 'Cargando...'}
    >
      {message && <div className="urano-loading-message">{message}</div>}
      <div className="urano-loading-bar" />
    </div>
  );
};

