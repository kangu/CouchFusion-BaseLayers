export default defineNuxtConfig({
  extends: ['../products'],

  runtimeConfig: {
    orders: {
      productsTypeId: '',
    },
  },
})
