-- Run once as SQLDB_APP in the local test PDB.
create table customers (
  id number primary key, name varchar2(80) not null, city varchar2(40)
);
create table orders (
  id number primary key,
  customer_id number not null references customers(id),
  amount number(10,2) not null check (amount >= 0),
  ordered_at date default sysdate not null,
  status varchar2(20) default 'NEW' not null
);
create index orders_customer_ix on orders(customer_id);
create sequence orders_seq start with 10001;
create table order_log (
  order_id number, old_status varchar2(20), new_status varchar2(20),
  changed_at timestamp default systimestamp
);
create trigger orders_audit after update of status on orders
for each row
begin
  insert into order_log(order_id,old_status,new_status)
  values (:new.id,:old.status,:new.status);
end;
/
insert into customers
select level, 'Customer ' || level,
       case mod(level,3) when 0 then 'Praha' when 1 then 'Brno'
         else 'Ostrava' end
from dual connect by level <= 500;
insert into orders
select level, mod(level,500)+1, mod(level*2371,100000)/100,
       trunc(sysdate)-mod(level,365),
       case mod(level,3) when 0 then 'NEW' when 1 then 'PAID'
         else 'SHIPPED' end
from dual connect by level <= 10000;
update orders set status='SHIPPED' where id<=10;
commit;
create view customer_totals as
select c.id, c.name, count(o.id) order_count, sum(o.amount) total
from customers c left join orders o on c.id=o.customer_id
group by c.id, c.name;
create synonym clients for sqldb_app.customers;
create function order_total(p_id number) return number is
  v_total number;
begin
  select sum(amount) into v_total from orders where customer_id=p_id;
  return nvl(v_total,0);
end;
/
create procedure pay_order(p_id number) is
begin
  update orders set status='PAID' where id=p_id;
end;
/
create package sales as
  function outstanding return number;
end sales;
/
create package body sales as
  function outstanding return number is
    total number;
  begin
    select sum(amount) into total from orders where status='NEW';
    return nvl(total,0);
  end;
end sales;
/
-- Two intentional errors for the explorer's INVALID icon.
create procedure demo_invalid_proc is
begin
  demo_missing_proc;
end;
/
create function demo_invalid_fn return number is
begin
  return demo_missing_fn();
end;
/
create table demo_deleted (id number);
drop table demo_deleted;
grant select on customer_totals to sqldb_report;
grant select on customers to sqldb_report;
grant select on orders to sqldb_report;
