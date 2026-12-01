import React from "react";
import { ImagePlus } from "lucide-react";
import { CachedImage } from "../common/CachedImage";

/** Troca de foto (só o dono do veículo): a própria foto é o botão, como no cartão do trabalho atual do motorista. */
export type VehicleCardEdit = {
  busy: boolean; canEdit: boolean; pending?: boolean; error?: string | null;
  inputRef: React.Ref<HTMLInputElement>; onFileSelected: (event: React.ChangeEvent<HTMLInputElement>) => void; onPick: () => void;
};

/**
 * Cartão de veículo da Arena no MESMO formato do trabalho atual do motorista: foto com cantos arredondados dentro do cartão (proporção 2,3),
 * linha com o nome do veículo e o rótulo à direita. As regras ficam em `Arena.css` (`.arena-vc*`) de propósito: não importa as folhas do
 * painel do motorista, para não mudar a ordem do CSS daquela tela.
 * Com `edit`, tocar na foto adiciona ou substitui; com `onOpen`, abre a ficha; sem nenhum, é só leitura (fotos de outras pessoas).
 */
export function VehicleCard({ name, meta, tag, src, edit, onOpen, unavailable, testId, emptyText = "Foto não informada" }: {
  name: string; meta: string; tag?: string; src?: string | null; edit?: VehicleCardEdit; onOpen?: () => void; unavailable?: boolean; testId?: string; emptyText?: string;
}) {
  const image = src ? <CachedImage src={src} alt={`Foto de ${name}`} className="h-full w-full object-cover" />
    : <span className="arena-vc-empty">{edit ? <><ImagePlus size={20} aria-hidden="true" /> Adicionar foto do veículo</> : emptyText}</span>;
  return <section className="arena-vc" aria-label={name} data-testid={testId} data-unavailable={unavailable ? "1" : "0"}>
    {edit ? <input ref={edit.inputRef} type="file" accept="image/*" hidden aria-label={`Foto de ${name}`} onChange={edit.onFileSelected} /> : null}
    {edit
      ? <button type="button" className="arena-vc-photo" disabled={edit.busy || !edit.canEdit} aria-label={src ? "Substituir foto do veículo" : "Adicionar foto do veículo"} onClick={edit.onPick}>
        {image}{edit.busy && <span className="arena-vc-busy">Salvando…</span>}</button>
      : onOpen
        ? <button type="button" className="arena-vc-photo" disabled={unavailable} aria-label={`Abrir a ficha de ${name}`} onClick={onOpen}>{image}</button>
        : <div className="arena-vc-photo">{image}</div>}
    {edit?.error && <p role="alert" className="arena-vc-note" data-tone="error">{edit.error}</p>}
    {edit?.pending && !edit.busy && <p role="status" className="arena-vc-note">Foto salva no aparelho. Sincronização pendente; será tentada quando a conexão voltar.</p>}
    <div className="arena-vc-line">
      <div className="arena-vc-name"><strong>{name}</strong>{meta ? <small>{meta}</small> : null}</div>
      {tag ? <span className="arena-vc-tag">{tag}</span> : null}
    </div>
  </section>;
}
