<script setup lang="ts">
import ProductAdminFrame from "../../../components/editor/ProductAdminFrame.vue";
definePageMeta({ layout:"admin-workspace",middleware:["auth","role-auth"],authAllowedRoles:["admin"] });
</script>
<template><ProductAdminFrame eyebrow="Legacy intake" title="Migrations" description="Dry-run and execution controls for importing an app repository's legacy product documents into the products database."><section class="migration-state"><span>Migration engine</span><h2>Awaiting source configuration</h2><p>The protected migration service will discover legacy types, fields, products, and SKUs without coupling this layer to a consuming repository.</p></section></ProductAdminFrame></template>
<style scoped>.migration-state{border:1px solid #d6ccbf;background:repeating-linear-gradient(-45deg,#f5efe6,#f5efe6 12px,#eee6da 12px,#eee6da 24px);padding:2rem}.migration-state span{color:#d9480f;font-size:.65rem;font-weight:800;letter-spacing:.14em;text-transform:uppercase}.migration-state h2{margin:.5rem 0;font:600 1.6rem/1 Georgia,serif}.migration-state p{max-width:46rem;color:#74695d;line-height:1.6}</style>
