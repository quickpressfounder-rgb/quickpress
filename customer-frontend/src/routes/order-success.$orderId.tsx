import { createFileRoute, redirect } from "@tanstack/react-router";

/**
 * Legacy /order-success/$orderId route permanently redirects straight to live order tracking.
 */
export const Route = createFileRoute("/order-success/$orderId")({
  beforeLoad: ({ params }) => {
    throw redirect({
      to: "/track/$orderId",
      params: { orderId: params.orderId },
      replace: true,
    });
  },
  component: () => null,
});
