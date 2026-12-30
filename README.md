# GeoVista Explorer

A small web map for saving places and areas. Drop points or draw polygons, name them, and they are stored in PostgreSQL through an ASP.NET Core API.

![GeoVista Explorer showing saved landmarks and areas in Turkey](docs/screenshot.png)

## Features

- Add points and draw areas directly on an OpenStreetMap base map
- Drag points and corners to adjust a shape; changes are saved automatically
- Search saved places by name, filter by type, and click one to fly to it
- See coordinates for points and the size of areas
- Server-side validation of names and geometries
- Works on desktop and phone screens

## Tech stack

| Layer    | Technology                                                  |
|----------|-------------------------------------------------------------|
| Backend  | ASP.NET Core Web API (.NET 10), Entity Framework Core       |
| Database | PostgreSQL (geometries stored as Well-Known Text)           |
| Geometry | NetTopologySuite                                            |
| Frontend | Plain HTML, CSS and JavaScript with OpenLayers              |

## Getting started

You need the [.NET 10 SDK](https://dotnet.microsoft.com/download) and a running [PostgreSQL](https://www.postgresql.org/download/) server.

```bash
git clone https://github.com/ahmedo32/GeoVista-Explorer.git
cd GeoVista-Explorer/MapApplication2

# Store your database password outside the repository
dotnet user-secrets set "ConnectionStrings:DefaultConnection" "Host=localhost;Database=geovista;Username=postgres;Password=YOUR_PASSWORD"

dotnet run
```

Then open <http://localhost:5100>. In development the database and its table are created on first start.

API documentation (Swagger UI) is at <http://localhost:5100/swagger>.

## API

| Method | Route                 | Description          |
|--------|-----------------------|----------------------|
| GET    | `/api/geoentity`      | List all places      |
| GET    | `/api/geoentity/{id}` | Get one place        |
| POST   | `/api/geoentity`      | Create a place       |
| PUT    | `/api/geoentity/{id}` | Rename or reshape it |
| DELETE | `/api/geoentity/{id}` | Delete it            |

Request body for `POST` and `PUT`. Coordinates are longitude then latitude:

```json
{ "name": "Galata Tower", "wkt": "POINT(28.974170 41.025661)" }
```

Only `Point` and `Polygon` geometries are accepted. The type is derived from the geometry.

## Project structure

```
MapApplication2/
├── Controllers/    API endpoints
├── Services/       Database access
├── Migrations/     Entity Framework migrations
├── wwwroot/        Frontend
└── Program.cs      App setup
```

## Limitations

There is no user authentication, so anyone who can reach the server can change the data. Run it locally, or add authentication before hosting it.

## Background

This started as an internship project in 2024 and was later fixed up and modernised.

## License

[MIT](LICENSE)
