import React from 'react';

/**
 * Reusable IT Helpdesk Assistant brand icon:
 * Dark-navy headset with microphone boom framing a Linaheim-red circular
 * speech bubble containing three centered chat dots.
 *
 * Uses a transparent background and crisp vector paths so it scales cleanly
 * from 16px avatars up to larger welcome graphics in both Light and Dark Mode.
 */
export default function AssistantIcon({ className = 'w-6 h-6', title = null }) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`shrink-0 ${className}`}
      role={title ? 'img' : undefined}
      aria-label={title || undefined}
      aria-hidden={title ? undefined : true}
      data-testid="assistant-brand-icon"
    >
      {title ? <title>{title}</title> : null}

      {/* Headset band, ear cups, and microphone boom */}
      <g className="text-[#2b3f54] dark:text-[#cbd5e1]">
        {/* Headband arc */}
        <path
          d="M12.5 28.5C12.5 17.73 21.23 9 32 9C42.77 9 51.5 17.73 51.5 28.5"
          stroke="currentColor"
          strokeWidth="4.25"
          strokeLinecap="round"
        />

        {/* Left ear cup */}
        <rect
          x="7.5"
          y="25"
          width="7.5"
          height="14"
          rx="2.75"
          fill="currentColor"
        />

        {/* Right ear cup */}
        <rect
          x="49"
          y="25"
          width="7.5"
          height="14"
          rx="2.75"
          fill="currentColor"
        />

        {/* Microphone boom curving from left ear cup to center-bottom */}
        <path
          d="M12.5 38.5C13.5 47.2 21.2 53.5 30.2 53.5"
          stroke="currentColor"
          strokeWidth="3.25"
          strokeLinecap="round"
        />

        {/* Microphone tip */}
        <circle cx="31.5" cy="53.5" r="3" fill="currentColor" />
      </g>

      {/* Red circular speech bubble with lower-right tail */}
      <path
        d="M32 17.5C24.544 17.5 18.5 23.544 18.5 31C18.5 38.456 24.544 44.5 32 44.5C34.48 44.5 36.805 43.832 38.805 42.665L45.5 44.75L43.21 38.55C44.655 36.41 45.5 33.805 45.5 31C45.5 23.544 39.456 17.5 32 17.5Z"
        stroke="#ed1c24"
        strokeWidth="3.75"
        strokeLinejoin="round"
      />

      {/* Three chat dots inside the speech bubble */}
      <circle cx="26" cy="31" r="2.25" fill="#ed1c24" />
      <circle cx="32" cy="31" r="2.25" fill="#ed1c24" />
      <circle cx="38" cy="31" r="2.25" fill="#ed1c24" />
    </svg>
  );
}
