import * as React from "react";

type Props = { children?: React.ReactNode };

const isAsync = (type: unknown): type is (props: unknown) => Promise<React.ReactNode> =>
  typeof type === "function" && type.constructor.name === "AsyncFunction";

/**
 * A page's tree with its server components run: every async component in it (and in its
 * children) is awaited, so what's left renders in a test like any client screen. Wrappers that
 * read the session themselves (RequirePermission) are mocked by the test.
 */
export async function serverTree(node: React.ReactNode): Promise<React.ReactNode> {
  if (Array.isArray(node)) return Promise.all(node.map(serverTree));
  if (node instanceof Promise) return serverTree(await node);
  if (!React.isValidElement<Props>(node)) return node;
  if (isAsync(node.type)) return serverTree(await node.type(node.props));
  if (node.props.children === undefined) return node;
  const children = await serverTree(node.props.children);
  return React.cloneElement(node, undefined, ...(Array.isArray(children) ? children : [children]));
}
