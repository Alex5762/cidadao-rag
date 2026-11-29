const phases = [
  { n: "1", name: "Esqueleto + lógica pura + CI", done: true },
  { n: "2", name: "Ingestão Câmara/IBGE + embeddings pgvector", done: false },
  { n: "3", name: "Busca híbrida + evals de recall no CI", done: false },
  { n: "4", name: "Geração com citações + RBAC fim-a-fim + suíte de injeção", done: false },
  { n: "5", name: "UI de chat + rate limit + painel de custo/latência", done: false },
];

export default function Home() {
  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-6 px-6 py-16">
      <header>
        <h1 className="text-3xl font-bold tracking-tight text-amber-400">
          Cidadão RAG
        </h1>
        <p className="mt-2 text-zinc-400">
          Busca e resposta sobre dados públicos brasileiros — leis (Câmara dos
          Deputados) e estatísticas (IBGE) — com citações verificáveis, RBAC
          aplicado na recuperação antes do modelo ver o contexto, e avaliações
          de recall bloqueando merge no CI.
        </p>
      </header>

      <section>
        <h2 className="text-lg font-semibold">Roadmap</h2>
        <ul className="mt-3 flex flex-col gap-2">
          {phases.map((p) => (
            <li key={p.n} className="flex items-start gap-3 text-sm">
              <span
                className={
                  p.done
                    ? "mt-0.5 text-emerald-400"
                    : "mt-0.5 text-zinc-600"
                }
              >
                {p.done ? "●" : "○"}
              </span>
              <span className={p.done ? "text-zinc-200" : "text-zinc-500"}>
                Fase {p.n} — {p.name}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <footer className="border-t border-zinc-800 pt-4 text-xs text-zinc-500">
        Fase 1: lógica de chunking, RBAC e fusão de ranqueamento coberta por
        testes unitários. Interface de chat chega na Fase 5.
      </footer>
    </main>
  );
}
