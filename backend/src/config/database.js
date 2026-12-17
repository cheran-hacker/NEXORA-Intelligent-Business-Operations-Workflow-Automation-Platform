import mongoose from "mongoose";

export async function connectDatabase(uri, mongooseClient = mongoose) {
  if (!uri) {
    throw new Error("A MongoDB URI is required to connect to the database.");
  }
  await mongooseClient.connect(uri);
  return mongooseClient.connection;
}

export async function closeDatabase(mongooseClient = mongoose) {
  if (mongooseClient.connection.readyState !== 0) {
    await mongooseClient.disconnect();
  }
}

export function isDatabaseReady(mongooseClient = mongoose) {
  return mongooseClient.connection.readyState === 1;
}

