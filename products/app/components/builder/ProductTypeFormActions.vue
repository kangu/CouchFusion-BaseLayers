<script setup lang="ts">
withDefaults(defineProps<{
  saving?: boolean;
  deleting?: boolean;
  showDelete?: boolean;
  disabled?: boolean;
}>(), {
  saving: false,
  deleting: false,
  showDelete: false,
  disabled: false,
});

const emit = defineEmits<{
  (event: "save"): void;
  (event: "cancel"): void;
  (event: "remove"): void;
}>();
</script>

<template>
  <div class="product-type-actions">
    <button
      v-if="showDelete"
      class="pa-button pa-button--danger"
      data-testid="delete-type"
      type="button"
      :disabled="saving || deleting"
      @click='emit("remove")'
    >
      {{ deleting ? "Deleting…" : "Delete type" }}
    </button>
    <button
      class="pa-button pa-button--secondary"
      type="button"
      :disabled="saving || deleting"
      @click='emit("cancel")'
    >
      Cancel
    </button>
    <button
      class="pa-button pa-button--primary"
      data-testid="save-type"
      type="button"
      :disabled="disabled || saving || deleting"
      @click='emit("save")'
    >
      {{ saving ? "Saving…" : "Save type" }}
    </button>
  </div>
</template>

<style scoped>
.product-type-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 0.65rem;
}

@media (max-width: 800px) {
  .product-type-actions {
    width: 100%;
  }

  .product-type-actions .pa-button {
    width: 100%;
  }
}
</style>
