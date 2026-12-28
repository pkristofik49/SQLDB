import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

export function seedDemo(directory, store) {
  const filename = resolve(directory, 'demo.sqlite');
  if (!existsSync(filename)) {
    const db = new DatabaseSync(filename);
    db.exec(
      [
        'PRAGMA foreign_keys=ON;',
        '      CREATE TABLE customers (id INTEGER PRIMARY KEY, name ' +
          'TEXT NOT NULL, email TEXT NOT NULL UNIQUE, city TEXT, ' +
          'created_at TEXT NOT NULL);',
        '      CREATE TABLE products (id INTEGER PRIMARY KEY, name ' +
          'TEXT NOT NULL, category TEXT NOT NULL, price REAL NOT NULL, ' +
          'stock INTEGER NOT NULL DEFAULT 0);',
        '      CREATE TABLE orders (id INTEGER PRIMARY KEY, ' +
          'customer_id INTEGER NOT NULL REFERENCES customers(id), status ' +
          "TEXT NOT NULL DEFAULT 'pending', total REAL NOT NULL, " +
          'created_at TEXT NOT NULL);',
        '      CREATE TABLE order_items (id INTEGER PRIMARY KEY, ' +
          'order_id INTEGER NOT NULL REFERENCES orders(id), product_id ' +
          'INTEGER NOT NULL REFERENCES products(id), quantity INTEGER ' +
          'NOT NULL, unit_price REAL NOT NULL);',
        '      CREATE TABLE activity_log (id INTEGER PRIMARY KEY, ' +
          'action TEXT NOT NULL, created_at TEXT DEFAULT ' +
          'CURRENT_TIMESTAMP);',
        '      CREATE INDEX idx_orders_customer ON orders(customer_id);',
        '      CREATE INDEX idx_orders_status ON orders(status);',
        '      CREATE VIEW customer_orders AS SELECT c.id, c.name, ' +
          'c.email, c.city, COUNT(o.id) AS orders_count, ' +
          'COALESCE(SUM(o.total), 0) AS total_spent FROM customers c ' +
          'LEFT JOIN orders o ON o.customer_id = c.id GROUP BY c.id;',
        '      CREATE VIEW revenue_by_status AS SELECT status, ' +
          'COUNT(*) AS orders_count, ROUND(SUM(total), 2) AS revenue ' +
          'FROM orders GROUP BY status;',
        '      CREATE TRIGGER log_new_order AFTER INSERT ON orders ' +
          "BEGIN INSERT INTO activity_log(action) VALUES ('New order #' " +
          '|| NEW.id); END;',
      ].join('\n'),
    );
    const customers = [
      ['Anna Nováková', 'anna.novakova@example.cz', 'Praha'],
      ['Tomáš Dvořák', 'tomas.dvorak@example.cz', 'Brno'],
      ['Eliška Svobodová', 'eliska.svobodova@example.cz', 'Ostrava'],
      ['Jakub Černý', 'jakub.cerny@example.cz', 'Praha'],
      ['Tereza Procházková', 'tereza.prochazkova@example.cz', 'Plzeň'],
      ['Martin Kučera', 'martin.kucera@example.cz', 'Olomouc'],
      ['Adéla Veselá', 'adela.vesela@example.cz', 'Brno'],
      ['Filip Horák', 'filip.horak@example.cz', 'Liberec'],
      ['Karolína Němcová', 'karolina.nemcova@example.cz', 'Praha'],
      ['David Pokorný', 'david.pokorny@example.cz', 'Zlín'],
      ['Lucie Marková', 'lucie.markova@example.cz', 'Pardubice'],
      ['Petr Král', 'petr.kral@example.cz', 'České Budějovice'],
    ];
    const insertCustomer = db.prepare(
      'INSERT INTO customers VALUES (?, ?, ?, ?, ?)',
    );
    customers.forEach((c, i) =>
      insertCustomer.run(
        i + 1,
        ...c,
        `2026-11-${String(i + 3).padStart(2, '0')} 09:30:00`,
      ),
    );
    const products = [
      ['Mechanická klávesnice', 'Příslušenství', 2490, 38],
      ['USB-C hub', 'Příslušenství', 1290, 64],
      ['Monitor 27″', 'Monitory', 6990, 21],
      ['Bezdrátová myš', 'Příslušenství', 890, 112],
      ['Notebook Pro 14', 'Notebooky', 32990, 15],
      ['Stolní lampa', 'Kancelář', 1490, 42],
    ];
    const insertProduct = db.prepare(
      'INSERT INTO products VALUES (?, ?, ?, ?, ?)',
    );
    products.forEach((p, i) => insertProduct.run(i + 1, ...p));
    const insertOrder = db.prepare('INSERT INTO orders VALUES (?, ?, ?, ?, ?)');
    const insertItem = db.prepare(
      'INSERT INTO order_items VALUES (?, ?, ?, ?, ?)',
    );
    for (let i = 1; i <= 36; i++) {
      const productIndex = (i - 1) % products.length;
      const quantity = (i % 3) + 1;
      insertOrder.run(
        i,
        ((i - 1) % 12) + 1,
        [
          'completed',
          'completed',
          'processing',
          'pending',
          'cancelled',
          'completed',
        ][i % 6],
        products[productIndex][2] * quantity,
        `2026-12-${String(((i - 1) % 21) + 1).padStart(2, '0')} 10:15:00`,
      );
      insertItem.run(
        i,
        i,
        productIndex + 1,
        quantity,
        products[productIndex][2],
      );
    }
    db.close();
  }
  if (!store.get('demo-sqlite'))
    store.save({
      id: 'demo-sqlite',
      name: 'Demo · E-shop',
      type: 'sqlite',
      filename,
      readOnly: true,
      color: 'green',
    });
}
