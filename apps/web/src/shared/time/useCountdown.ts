import { useEffect, useState } from "react";

export function deadlineAfter(milliseconds: number) {
  return Date.now() + milliseconds;
}

export function useCountdown(deadline: number) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const update = () => setNow(Date.now());
    update();
    if (deadline <= Date.now()) return;

    const timer = window.setInterval(() => {
      update();
      if (deadline <= Date.now()) window.clearInterval(timer);
    }, 100);
    return () => window.clearInterval(timer);
  }, [deadline]);

  return Math.max(0, Math.ceil((deadline - now) / 1000));
}
