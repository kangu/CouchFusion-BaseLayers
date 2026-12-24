import { inject, ref, type InjectionKey, type Ref } from "vue";

// All nested pickers and editor panels share the active workbench's permissions.
export const canManageSiteKey: InjectionKey<Readonly<Ref<boolean>>> = Symbol("canManageSite");

export const useCanManageSite = () => inject(canManageSiteKey, ref(false));
