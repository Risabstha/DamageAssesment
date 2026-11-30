TypeORM automatically creates a migrations tracking table when you run migrations, provided migrations are configured correctly.

Whenever you need to create a new table, modify an existing table, add a column, create an index, or change a relationship, you create a new migration file.

Generate a migration file and then run it, TypeORM:
    1. Executes the migration's up() method.
    2. Applies the SQL changes to PostgreSQL.
    3. Automatically inserts a record into the migrations table.


1. What are database migrations?
    Suppose you initially create a users table:
        CREATE TABLE users (
            id SERIAL PRIMARY KEY,
            username VARCHAR(100),
            email VARCHAR(255),
            password_hash VARCHAR(255)
        );

    Later, you decide to add role_id.

    Instead of manually modifying the database, you create a migration:
        ALTER TABLE users
        ADD COLUMN role_id INTEGER REFERENCES roles(id);

    This migration records a database structure change.


2. Why are migrations useful?
    Imagine you're working with three environments:
        - Development (your local computer)
        - Testing (testing server)
        - Production (live application)
    Without migrations, you might manually update each database.

    This creates problems:
        - One database might have different columns.
        - You might forget to apply a database change.
        - Other developers might have different schemas.
        - Rolling back changes becomes difficult.
    With migrations, you can apply the same schema changes consistently across environments.

4. Which migration tool should you use with NestJS?
    It depends on your database and ORM.

    Technology	                |    Migration tool
    ----------------------------|---------------------------
    PostgreSQL + Prisma	        |    Prisma Migrate
    PostgreSQL + TypeORM	    |    TypeORM Migrations
    PostgreSQL + Drizzle	    |    Drizzle Kit
    MySQL + Prisma	            |    Prisma Migrate
    MongoDB + Mongoose	        |    No built-in equivalent; migration libraries are available