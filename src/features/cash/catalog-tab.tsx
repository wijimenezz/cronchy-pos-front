"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { CategoriesSection } from "./catalog/categories";
import { SuppliersSection } from "./catalog/suppliers";
import { SuppliesSection } from "./catalog/supplies";

const TABS = [
  { id: "supplies", label: "Insumos" },
  { id: "suppliers", label: "Proveedores" },
  { id: "categories", label: "Categorías" },
] as const;

/**
 * El catálogo de GASTOS (BR-CASH-004/008): lo que se compra, a quién y en qué grupo se suma.
 * No son los productos que se venden. Lo administra el encargado; el cajero, con su código.
 */
export function CatalogTab() {
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("supplies");
  return (
    <div className="space-y-4">
      <p className="max-w-3xl text-sm text-muted-foreground">
        Lo que se elige al registrar un gasto: <strong>qué</strong> compraste (insumos), <strong>a quién</strong> (proveedores) y{" "}
        <strong>en qué grupo</strong> se suma (categorías). No son los productos que vendes. Nada se borra: lo que ya no uses, desactívalo.
      </p>
      <div role="tablist" aria-label="Catálogo" className="inline-grid grid-cols-3 rounded-lg bg-muted p-1 text-sm">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cn("h-10 rounded-md px-5 font-medium", tab === t.id ? "bg-card shadow-sm" : "text-muted-foreground")}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === "supplies" && <SuppliesSection />}
      {tab === "suppliers" && <SuppliersSection />}
      {tab === "categories" && <CategoriesSection />}
    </div>
  );
}
