import React, { useState } from "react";

/** Miniatura local sem metadados. O arquivo original nunca vai para o documento. */
export async function fleetThumbnail(file: File) {
  if (!/^image\/(jpeg|png|webp)$/i.test(file.type) || file.size > 16 * 1024 * 1024)
    throw new Error("Escolha uma foto JPG, PNG ou WebP de até 16 MB.");
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas"), ctx = canvas.getContext("2d");
    if (!ctx) throw new Error();
    for (const width of [960, 720, 512, 320]) {
      const scale = Math.min(1, width / image.naturalWidth, width * .75 / image.naturalHeight);
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      ctx.fillStyle = "#0c181b";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      const data = canvas.toDataURL("image/jpeg", .78);
      if (data.startsWith("data:image/jpeg;base64,") && data.length <= 85000) return data;
    }
    throw new Error();
  } finally { URL.revokeObjectURL(url); }
}

export function FleetPhotoField({ value, disabled, onChange, onBusy }: {
  value: string; disabled: boolean; onChange: (data: string) => void; onBusy: (busy: boolean) => void;
}) {
  const [error, setError] = useState("");
  return <div className="nvu-sheet-field">
    <label>Foto do veículo (opcional)
      <input type="file" accept="image/jpeg,image/png,image/webp" className="block w-full py-2 text-sm"
        disabled={disabled} onChange={async e => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          setError(""); onBusy(true);
          try { onChange(await fleetThumbnail(file)); }
          catch (err) { setError(err instanceof Error && err.message.startsWith("Escolha") ? err.message : "Não foi possível abrir a foto. Escolha outra."); }
          finally { onBusy(false); }
        }} />
    </label>
    {error && <p role="alert">{error}</p>}
    {value && <><img src={value} alt="Prévia da foto do veículo" className="w-full h-32 object-contain rounded-lg" />
      <button type="button" disabled={disabled} onClick={() => onChange("")}>Remover foto</button></>}
    <p className="nvu-sheet-hint">O motorista verá a foto ao receber a operação.</p>
  </div>;
}
