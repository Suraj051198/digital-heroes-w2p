"use client";

import dynamic from "next/dynamic";
import type { DesignDoc } from "@/lib/design/schema";

// Konva needs the browser canvas, so the designer is never rendered on the server.
const Designer = dynamic(() => import("./Designer"), {
  ssr: false,
  loading: () => <p className="py-20 text-center text-steel">Loading designer…</p>,
});

export default function DesignerLoader(props: {
  designId: string;
  userId: string;
  initialDoc: DesignDoc;
  revision?: { orderId: string; orderNumber: string };
}) {
  return <Designer {...props} />;
}
