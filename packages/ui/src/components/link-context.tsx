"use client";

import * as React from "react";

export type LinkComponent = React.ComponentType<React.ComponentProps<"a"> & { href: string }>;

const AnchorLink: LinkComponent = (props) => <a {...props} />;

const LinkContext = React.createContext<LinkComponent>(AnchorLink);

/** Which component renders links inside the design system. The app passes its router link (next/link); the default is a plain `<a>`. */
function LinkProvider({ component, children }: { component: LinkComponent; children: React.ReactNode }) {
  return <LinkContext.Provider value={component}>{children}</LinkContext.Provider>;
}

function useLinkComponent(): LinkComponent {
  return React.useContext(LinkContext);
}

export { LinkProvider, useLinkComponent };
