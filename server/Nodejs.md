
Node.js handles concurrent requests.

1. What Node.js normally does?
    - A Node.js server generally executes your JavaScript on one main thread, managed by the event loop.
    - It can keep many requests in progress because most APIs spend time waiting for external work:
        async function getUser() {
            const user = await database.findUser();
            return user;
        }
        Here:
           * Node sends a query to the database.
           * The database performs the work.
           * Node can process other requests while waiting.
           * When the result arrives, Node resumes this function.
           * The important part is that waiting for the database does not occupy the main thread.

2. Why using Seperate helper for layers endpoint (building footprint) - 
    > we are getting footprint from a file (not using db operation)- The server calculated the footprints using synchronous GDAL        operations, which kept its main thread busy.
    Now, the main server sends the geometry to another Node.js process:
             Main server                       Helper process
            -------------------------------------------------------
            Receive /layers
            Send geometry -------------------> Calculate layers
            Wait asynchronously              |
            Handle /auth/me                  | Still calculating
            Return login result              |
            Preview opens                    |
            Receive layers <------------------ Finish calculation
            Return layers
    The main thread(server) is waiting asynchronously, rather than performing the heavy calculation itself. That leaves it available for authentication and other requests.

    The layers may still take several seconds, but their calculation no longer occupies the main server thread.


Mistake:
    Previously : Layer endpoint was -
   >    1. Asynchronous: the database works elsewhere.
        const geometry = await this.reports.geometry(req.user.id, id);

   >    2. Synchronous: the server performs these calculations directly.
        return this.analysis.mapLayers(this.analysis.validate(geometry));
    
    The first line waits for the database and allows other requests to proceed.
    But mapLayers then performs synchronous work:

       * Opens geospatial datasets.
       * Iterates through building and ward features.
       * Checks geometry intersections.
       * Calculates per-ward population and building counts.
       * Converts geometries into response coordinates.

   >    Inside mapLayers, the code effectively does:
        for (const feature of layer.features) {
            const geometry = feature.getGeometry();
            geometry.intersects(boundary);
        }
   >    Each iteration must finish before the next one starts. These GDAL calls execute synchronously: the calling thread waits inside the call until GDAL finishes. There is no pending asynchronous operation that releases the thread.
        

            Browser                           Main server thread
            ----------------------------------------------------------------------
            Send /layers -------------------> Start synchronous GDAL calculation
                                            |
            Click Preview                   | Still calculating
            Send /auth/me ----------------> | Cannot handle this promptly yet
                                            |
                                        Finish calculation
                                        Handle /auth/me
            Receive login result <----------|
            Open Preview
        The browser sent /auth/me independently. There was no requirement for it to wait for /layers.

        However, the server’s main thread was occupied. It could not promptly execute the authentication handler—or resume asynchronous authentication work that was already waiting.

        Preview waits for the login check, so the delayed login response made Preview appear stuck.