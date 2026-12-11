import type { Metadata } from "next";

import { CheckoutScreen } from "@/components/store/checkout/checkout-screen";

export const metadata: Metadata = { title: "Finalizar compra", robots: { index: false } };

export default function CheckoutPage() {
  return <CheckoutScreen />;
}
