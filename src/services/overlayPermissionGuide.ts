/** Shown only after Android reports that the Pro overlay permission is missing. */
export function explainOverlayPermissionBeforeSettings(): void {
  window.alert(
    "Para mostrar o botão do Modo Pro sobre o simulador, autorize a sobreposição da NVU na próxima tela.\n\n" +
    "O guia mostra cada passo. Se o Android bloquear o interruptor, ele leva você a Informações do app > menu ⋮ > " +
    "Permitir configurações restritas (confirme com a senha ou biometria) e depois de volta a Sobrepor a outros apps > NVU.\n\n" +
    "Prefere não mexer nas configurações? Em Iniciar trabalho > Modo pro, a bolha temporária libera a bolha com uma " +
    "única autorização de captura de tela."
  );
}
