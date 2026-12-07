import { absoluteUrl } from '@/lib/navigation-config';
import { siteConfig } from '@/lib/site-config';
import { source } from '@/lib/source';

type PageTreeNode = ReturnType<typeof source.getPageTree>['children'][number];

interface Section {
  title: string;
  links: string[];
}

function getNodeLinks(
  node: PageTreeNode,
  pages: Map<string, ReturnType<typeof source.getPages>[number]>,
): string[] {
  if (node.type === 'folder') {
    const children = node.index
      ? [node.index, ...node.children]
      : node.children;
    return children.flatMap((child) => getNodeLinks(child, pages));
  }

  const page = node.type === 'page' ? pages.get(node.url) : undefined;
  if (!page) {
    return [];
  }

  const { title, description } = page.data;
  // `.mdx` URLs are rewritten to the markdown route in next.config.mjs.
  const link = `- [${title}](${absoluteUrl(`${page.url}.mdx`)})`;
  return [description ? `${link}: ${description}` : link];
}

/** Builds /llms.txt (https://llmstxt.org) in the order of the docs sidebar. */
export function getLLMIndex(): string {
  const pages = new Map(source.getPages().map((page) => [page.url, page]));
  let current: Section = { title: 'Docs', links: [] };
  const sections = [current];

  for (const node of source.getPageTree().children) {
    if (node.type === 'separator') {
      current = { title: String(node.name ?? 'Docs'), links: [] };
      sections.push(current);
    } else if (node.type === 'folder') {
      sections.push({
        title: String(node.name),
        links: getNodeLinks(node, pages),
      });
    } else {
      current.links.push(...getNodeLinks(node, pages));
    }
  }

  return [
    `# ${siteConfig.name}`,
    `> ${siteConfig.description}`,
    ...sections
      .filter(({ links }) => links.length > 0)
      .map(({ title, links }) => `## ${title}\n\n${links.join('\n')}`),
  ]
    .join('\n\n')
    .concat('\n');
}
