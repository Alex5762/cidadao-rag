import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Cidadão RAG — dados públicos brasileiros com RBAC e evals",
  description:
    "Busca e resposta em leis e dados públicos do Brasil com citações verificáveis, RBAC aplicado na recuperação e avaliação de recall bloqueando merge no CI.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="pt-BR">
      <body className="min-h-screen bg-zinc-950 text-zinc-100 antialiased">
        {children}
      </body>
    </html>
  );
}
