/**
 * El número de la cuenta para mostrar e imprimir. La API ya lo trae con «#» («#021»);
 * el número offline de la tablet viene sin él («T1-014»). Se agrega solo si falta.
 */
export const orderNo = (displayNumber: string | null | undefined): string => {
  const n = (displayNumber ?? "").trim();
  return n.startsWith("#") ? n : `#${n}`;
};
