<script setup lang="ts">
import { useFetch } from '#imports';
import { freshCoursesData } from '../../utils/courses-fetch';
const props=defineProps<{offeringId:string;bookingId:string}>();
const {data,error,refresh}=await useFetch<{invoice:null|{checkoutId:string;state:string;mode:string;series:string;number:string}}>(`/api/admin/courses/offerings/${encodeURIComponent(props.offeringId)}/bookings/${encodeURIComponent(props.bookingId)}/invoice`,{getCachedData:freshCoursesData});
const labels:Record<string,string>={queued:'În așteptare',issuing:'Se emite',issued:'Emisă',review:'De verificat','local-draft':'Ciornă'};
</script>
<template><div class="booking-invoice"><p v-if="error">Factura nu poate fi verificată. <button type="button" @click="refresh()">Reîncearcă</button></p><p v-else>Factură: <strong>{{data?.invoice?labels[data.invoice.state]:'Neemisă'}}</strong><span v-if="data?.invoice?.number"> · {{data.invoice.series}} {{data.invoice.number}}</span><span v-if="data?.invoice?.mode==='draft'"> · Ciornă SmartBill</span></p><a v-if="data?.invoice?.state==='issued'&&data.invoice.mode==='invoice'" :href="`/api/admin/products/invoices/${data.invoice.checkoutId}/pdf`" target="_blank" rel="noopener">Deschide factura PDF</a></div></template>
<style scoped>.booking-invoice{font-size:.85rem}.booking-invoice p{margin-block:.5rem}</style>
