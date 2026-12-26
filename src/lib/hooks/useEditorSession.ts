import { useLayoutEffect, useRef } from "react";

export function useEditorSession(key: string | number | boolean | null) {
  const sessionRef = useRef(0);
  useLayoutEffect(() => () => {
    sessionRef.current += 1;
  }, [key]);
  return sessionRef;
}
