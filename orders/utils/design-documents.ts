import type { CouchDBDesignDocument } from '#database/utils/couchdb'

export const ordersDesignDocument: CouchDBDesignDocument = {
  _id: '_design/orders',
  language: 'javascript',
  views: {
    by_timestamp: {
      map: `function (doc) {
        if (doc.type === 'purchase' && (doc.timestamp || doc.createdAt)) {
          emit(doc.timestamp || doc.createdAt, doc);
        }
      }`
    },
    orders_by_status: {
      map: `function (doc) {
        if (doc.type === 'purchase') {
          emit([doc.status || 'unknown', doc.timestamp || doc.createdAt || doc._id], null);
        }
      }`
    },
    orders_by_payment_method: {
      map: `function (doc) {
        if (doc.type === 'purchase' && doc.payment && doc.payment.method) {
          emit([doc.payment.method, doc.timestamp || doc.createdAt || doc._id], null);
        }
      }`
    }
  }
}
