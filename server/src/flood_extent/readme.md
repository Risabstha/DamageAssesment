1. receives tif images for bands like NIR, RED ( NDVI)  Green, NIR (NDWI (McFeeters) and NIR, SWIR(NDWI- gao/vegeataion water context) - for sentinel landsats that provide tiff seperately of bands
or 
1. If one tif image have multiple bands like R,G,B,NIR,etc, then user specify which band represent RGB,NIR ,etc 

2. If AOI is provided use it to only process this area (geoJson or Shp) - aoi must be fully inside the tif imagery

3. Calculate NDVI or NDWI (acc. to what user wants )

4. allow user to find threshold that ndvi or ndwi ranging -1 to 1 to find the flood extent 

5. min pixel : it is to remove noise by eliminating those spots where min pix is less than specified

6. then create geoJson of the extent.