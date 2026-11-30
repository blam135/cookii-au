'use client';

import { Turnstile } from '@marsidev/react-turnstile';
import { useRef, useState } from 'react';

type VerificationResult =
  | { status: 'pending' | 'failed' }
  | { status: 'verified'; token: string };

export function useReviewVerification() {
  const [state, setState] = useState<VerificationResult & { version: number }>({
    status: 'pending',
    version: 0,
  });
  const latest = useRef(state);

  function update(result: VerificationResult, version = state.version) {
    if (
      latest.current.status === 'failed' ||
      latest.current.version !== state.version
    )
      return;
    const next = { ...result, version };
    latest.current = next;
    setState(next);
  }

  return {
    status: state.status,
    version: state.version,
    getToken: () =>
      latest.current.status === 'verified' ? latest.current.token : undefined,
    onChange: update,
    renew: () => update({ status: 'pending' }, state.version + 1),
  };
}

export default function ReviewVerification({
  onChange,
}: {
  onChange: (result: VerificationResult) => void;
}) {
  const pending = () => onChange({ status: 'pending' });
  const fail = () => onChange({ status: 'failed' });
  return (
    <Turnstile
      className="review-verification"
      siteKey={process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? ''}
      options={{
        size: 'flexible',
        theme: 'light',
        action: 'review',
        retry: 'never',
        refreshTimeout: 'never',
      }}
      aria-label="Spam verification"
      scriptOptions={{ onError: fail }}
      onSuccess={(token) =>
        onChange(token ? { status: 'verified', token } : { status: 'pending' })
      }
      onBeforeInteractive={pending}
      onExpire={pending}
      onTimeout={fail}
      onError={fail}
      onUnsupported={fail}
    />
  );
}
