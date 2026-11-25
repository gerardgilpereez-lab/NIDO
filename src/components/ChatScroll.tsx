'use client';

import { useEffect } from 'react';

/** Al abrir el chat se ve lo último, como en cualquier app de mensajería. */
export default function ChatScroll({ count }: { count: number }) {
  useEffect(() => {
    document.getElementById('chat-end')?.scrollIntoView({ block: 'end' });
  }, [count]);
  return <span id="chat-end" aria-hidden="true" />;
}
