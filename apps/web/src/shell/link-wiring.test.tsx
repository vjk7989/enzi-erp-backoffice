import { render, screen } from "@testing-library/react";
import { KpiStripItem, ListRow } from "@enzi/ui";

import { AppProviders } from "@/src/data/providers";

// next/link is replaced by a marker so the test can see which component rendered the link.
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a data-next-link="yes" href={href} {...rest}>
      {children}
    </a>
  ),
}));

describe("design-system links go through next/link", () => {
  it("a ListRow and a KpiStripItem inside the app providers", () => {
    render(
      <AppProviders>
        <ListRow href="/buying/quotes" title="Quotes row" />
        <KpiStripItem href="/buying/samples" label="Samples tile" value={3} />
      </AppProviders>,
    );
    for (const name of [/Quotes row/, /Samples tile/]) expect(screen.getByRole("link", { name })).toHaveAttribute("data-next-link", "yes");
  });
});
