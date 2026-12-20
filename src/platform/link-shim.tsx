import type { AnchorHTMLAttributes, ReactNode } from "react";

/**
 * Stand-in for next/link in the YouTube Playables bundle, which is built without Next.js.
 * The shell hides every link inside Playables, so this only has to compile.
 */
export default function Link({ href, children, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; children?: ReactNode }) {
  return (
    <a href={href} {...rest}>
      {children}
    </a>
  );
}
