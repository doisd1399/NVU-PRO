// Presentation fixture only: viagens confirmadas do trabalho atual, sem Firebase.
export const useTripHistory = () => ({ historicoTrips: (window as any).fixtureTrips || [], loading: false, refreshing: false, error: null });
